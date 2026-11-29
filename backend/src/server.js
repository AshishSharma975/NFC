import express from "express";
import compression from "compression";
import cors from "cors";
import morgan from "morgan";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure backend/.env is loaded regardless of execution working directory
dotenv.config({ path: path.resolve(__dirname, "../.env") });
dotenv.config();

import { connectDB } from "./config/db.js";
import cardRoutes from "./routes/cardRoutes.js";
import healthRoutes from "./routes/healthRoutes.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

const app = express();
const PORT = process.env.PORT || 5000;

// Trust proxies (Cloudflare tunnel / Vite proxy)
app.set("trust proxy", 1);

// Connect to MongoDB
connectDB();

// CORS setup
const allowedOrigins = process.env.CLIENT_ORIGIN
  ? process.env.CLIENT_ORIGIN.split(",").map((s) => s.trim())
  : ["http://localhost:5173", "http://localhost:3000"];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps, curl, QR scans)
      if (!origin || allowedOrigins.includes("*") || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, true); // Allow all in dev/scans, or filter strictly if needed
    },
    credentials: true,
  })
);


if (process.env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}
app.use(express.json({ limit: "256kb" }));
app.use(express.urlencoded({ extended: true, limit: "256kb" }));

app.disable("x-powered-by");
app.use(compression());

import fs from "fs";

const distPath = path.resolve(__dirname, "../../dist");
const hasFrontendBuild = fs.existsSync(distPath);

if (hasFrontendBuild) {
  // 1. Aggressive immutable caching for Vite's hashed bundles (instant 0ms repeat page loads)
  app.use(
    "/assets",
    express.static(path.resolve(distPath, "assets"), {
      maxAge: "1y",
      immutable: true,
    })
  );

  // 2. Static root assets (favicon, svg icons, web manifest) with 1 hour caching
  app.use(
    express.static(distPath, {
      maxAge: "1h",
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(".html")) {
          res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        }
      },
    })
  );
} else {
  app.get("/", (req, res) => {
    res.json({
      name: "Tapform NFC & Dynamic QR Backend API",
      status: "running",
      healthCheck: "/health",
      documentation: {
        list: "GET /api/cards",
        activate: "POST /api/cards/activate",
        update: "PUT /api/cards/:cardId",
        delete: "DELETE /api/cards/:cardId",
        getCard: "GET /api/cards/:cardId",
        scanRedirect: "GET /c/:cardId",
      },
    });
  });
}

// Ensure API responses are always real-time and never stale
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  next();
});

// Google Search Console Ownership Verification Route
app.get("/google6a150b943fa526a5.html", (req, res) => {
  res.type("text/html").send("google-site-verification: google6a150b943fa526a5.html");
});

// Sitemap.xml & Robots.txt for Google Search Indexing
app.get("/sitemap.xml", (req, res) => {
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://nfc-9mas.onrender.com/</loc>
    <lastmod>${new Date().toISOString().split("T")[0]}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>https://nfc-9mas.onrender.com/admin</loc>
    <lastmod>${new Date().toISOString().split("T")[0]}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>https://nfc-9mas.onrender.com/c/TF-01</loc>
    <lastmod>${new Date().toISOString().split("T")[0]}</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
  </url>
</urlset>`;
  res.type("application/xml").send(sitemapXml);
});

app.get("/robots.txt", (req, res) => {
  res.type("text/plain").send("User-agent: *\nAllow: /\nSitemap: https://nfc-9mas.onrender.com/sitemap.xml\n");
});

// App Routes
app.use(healthRoutes);
app.use(cardRoutes);

// If frontend build exists, fallback to index.html for SPA routes (e.g. /activate, /dashboard)
if (hasFrontendBuild) {
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api") || req.path.startsWith("/c/")) {
      return next();
    }
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}

// Catch-all 404 handler for API and static misses
app.use(notFoundHandler);
app.use(errorHandler);

import os from "os";

function getLocalIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) {
        return iface.address;
      }
    }
  }
  return "localhost";
}

const server = app.listen(PORT, "0.0.0.0", () => {
  const ip = getLocalIp();
  console.log(` NFC Backend server running on:`);
  console.log(`   - Local:   http://localhost:${PORT}`);
  if (ip !== "localhost") {
    console.log(`   - Network: http://${ip}:${PORT}`);
  }
  console.log(`📡 Redirect scanner ready at: http://localhost:${PORT}/c/:cardId`);
});


process.on("SIGTERM", () => {
  console.log("SIGTERM received. Shutting down gracefully...");
  server.close(() => {
    console.log("Server closed.");
    process.exit(0);
  });
});

export default app;
