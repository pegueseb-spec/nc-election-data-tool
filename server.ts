import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import axios from "axios";
import type { Server } from "http";

const PROXY_ALLOWED_HOST = "dl.ncsbe.gov";
const PROXY_CACHE_TTL_MS = 10 * 60 * 1000;

type CachedResponse = {
  contentType: string;
  payload: Buffer;
  expiresAt: number;
};

class ProxyValidationError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "ProxyValidationError";
    this.statusCode = statusCode;
  }
}

const proxyCache = new Map<string, CachedResponse>();
const inflightProxyRequests = new Map<string, Promise<CachedResponse>>();

function sanitizeProxyUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ProxyValidationError("Invalid URL");
  }

  if (parsed.protocol !== "https:") {
    throw new ProxyValidationError("Only https URLs are allowed");
  }

  if (parsed.hostname.toLowerCase() !== PROXY_ALLOWED_HOST) {
    throw new ProxyValidationError(`Only ${PROXY_ALLOWED_HOST} is allowed`);
  }

  return parsed;
}

async function startServer() {
  const app = express();
  const DEFAULT_PORT = 3000;

  // Proxy endpoint to bypass CORS for NCSBE data
  app.get("/api/proxy-ncsbe", async (req, res) => {
    const { url } = req.query;
    if (!url || typeof url !== "string") {
      return res.status(400).json({ error: "URL is required" });
    }

    try {
      const validatedUrl = sanitizeProxyUrl(url).toString();
      const now = Date.now();
      const cached = proxyCache.get(validatedUrl);

      if (cached && cached.expiresAt > now) {
        res.set("Content-Type", cached.contentType);
        res.set("X-Proxy-Cache", "HIT");
        res.send(cached.payload);
        return;
      }

      const existingRequest = inflightProxyRequests.get(validatedUrl);
      const requestPromise =
        existingRequest ??
        axios
          .get(validatedUrl, {
            responseType: "arraybuffer",
            timeout: 45000,
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
            },
          })
          .then((response) => {
            const cachedResponse: CachedResponse = {
              contentType: response.headers["content-type"] || "application/octet-stream",
              payload: Buffer.from(response.data),
              expiresAt: Date.now() + PROXY_CACHE_TTL_MS,
            };
            proxyCache.set(validatedUrl, cachedResponse);
            return cachedResponse;
          })
          .finally(() => {
            inflightProxyRequests.delete(validatedUrl);
          });

      if (!existingRequest) {
        inflightProxyRequests.set(validatedUrl, requestPromise);
      }

      const result = await requestPromise;

      res.set("Content-Type", result.contentType);
      res.set("X-Proxy-Cache", existingRequest ? "HIT-INFLIGHT" : "MISS");
      res.send(result.payload);
    } catch (error: any) {
      console.error(`Error proxying ${url}:`, error.message);
      const status = error.response?.status || error.statusCode || 500;
      res.status(status).json({ error: error.message });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const envPort = Number.parseInt(process.env.PORT || "", 10);
  const requestedPort = Number.isInteger(envPort) && envPort > 0 ? envPort : DEFAULT_PORT;

  const listenWithFallback = (startPort: number, attemptsLeft = 10): Promise<{ server: Server; port: number }> =>
    new Promise((resolve, reject) => {
      const server = app.listen(startPort, "0.0.0.0", () => {
        resolve({ server, port: startPort });
      });

      server.once("error", (error: any) => {
        if (error?.code === "EADDRINUSE" && attemptsLeft > 0) {
          console.warn(`Port ${startPort} is in use. Trying ${startPort + 1}...`);
          void listenWithFallback(startPort + 1, attemptsLeft - 1).then(resolve).catch(reject);
          return;
        }
        reject(error);
      });
    });

  const { port } = await listenWithFallback(requestedPort);
  console.log(`Server running on http://localhost:${port}`);
}

startServer();
