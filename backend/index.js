// backend/index.js
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import session from "express-session";
import MongoStore from "connect-mongo";
import multer from "multer";
import crypto from "crypto";
import { existsSync } from "fs";
import http from "http";
import { Server as SocketIOServer } from "socket.io";
import cookieParser from "cookie-parser";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

console.log("\n🔍 Starting KnowledgeHub backend");
console.log("PORT:", PORT);
console.log("MONGO_URI:", process.env.MONGO_URI ? "SET" : "NOT SET");
console.log("FRONTEND_ORIGIN:", process.env.FRONTEND_ORIGIN || "http://localhost:5173");
console.log("------------------------------------------------\n");

// ------------------ Mongo ------------------
const mongoURI = process.env.MONGO_URI || "mongodb://localhost:27017/knowledgehub";
mongoose
  .connect(mongoURI)
  .then(() => console.log("✅ Connected to MongoDB"))
  .catch((err) => {
    console.error("❌ MongoDB connection failed:", err?.message || err);
    process.exit(1);
  });

// ------------------ Middleware ------------------
app.use(cors({
  origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
  credentials: true,
}));
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(cookieParser());

// Session middleware (shared with Socket.IO)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const sessionStore = MongoStore.create({ mongoUrl: mongoURI, collectionName: "sessions" });

const sessionMiddleware = session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: sessionStore,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000,
  },
});

app.use(sessionMiddleware);

// ------------------ Uploads ------------------
const uploadsDir = path.join(__dirname, "../uploads");
if (!existsSync(uploadsDir)) {
  // create uploads dir
  await import("fs").then(fs => fs.mkdirSync(uploadsDir, { recursive: true }));
}
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => cb(null, `file-${Date.now()}-${Math.random().toString(36).slice(2)}.${file.originalname.split(".").pop()}`)
});
const upload = multer({ storage });
app.use("/uploads", express.static(uploadsDir));

// ------------------ HTTP & Socket.IO ------------------
const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: process.env.FRONTEND_ORIGIN || "http://localhost:5173",
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// helper to wrap express middleware for socket.io
const wrap = middleware => (socket, next) => middleware(socket.request, {}, next);

// apply cookieParser + sessionMiddleware to socket.request
io.use(wrap(cookieParser()));
io.use(wrap(sessionMiddleware));

// userId -> Set(socketId)
const userSockets = new Map();

// import LiveChat model for persistent live-chat messages (new)
import LiveChat from "./models/LiveChat.js";

// authorize socket connections using session
io.use((socket, next) => {
  const req = socket.request;
  if (req && req.session && req.session.user) {
    socket.user = req.session.user; // attach user info
    return next();
  }
  return next(new Error("unauthorized"));
});

io.on("connection", (socket) => {
  const user = socket.user || socket.request.session?.user;
  if (user && user.id) {
    const set = userSockets.get(user.id) || new Set();
    set.add(socket.id);
    userSockets.set(user.id, set);
    console.log(`Socket connected: ${socket.id} (user ${user.id} / ${user.role})`);
  } else {
    console.log("Socket connected (no session):", socket.id);
  }

  socket.on("join-room", (roomId) => {
    if (!socket.user) return;
    socket.join(roomId);
    socket.to(roomId).emit("user-joined", { socketId: socket.id, user: socket.user });
  });

  socket.on("leave-room", (roomId) => {
    socket.leave(roomId);
    socket.to(roomId).emit("user-left", { socketId: socket.id, user: socket.user });
  });

  // Persisted live-chat: save to DB then broadcast
  socket.on("chat-message", async (roomId, message) => {
    try {
      // message expected: { senderId?, senderName, text, metadata? }
      const doc = await LiveChat.create({
        roomId: roomId,
        senderId: message.senderId || null,
        senderModel: message.senderModel || (socket.user?.role === "teacher" ? "Teacher" : socket.user?.role === "student" ? "Student" : null),
        senderName: message.senderName || message.sender || (socket.user?.name || "Unknown"),
        text: message.text || message.message || "",
        metadata: message.metadata || {}
      });

      const payload = {
        _id: doc._id.toString(),
        roomId: doc.roomId,
        senderId: doc.senderId ? doc.senderId.toString() : null,
        senderName: doc.senderName,
        text: doc.text,
        createdAt: doc.createdAt
      };

      io.to(roomId).emit("chat-message", payload);
    } catch (err) {
      console.error("Failed to save chat message:", err);
      // fallback broadcast without DB id
      io.to(roomId).emit("chat-message", {
        _id: null,
        roomId,
        senderName: message.senderName || message.sender || (socket.user?.name || "Unknown"),
        text: message.text || message.message || "",
        createdAt: new Date()
      });
    }
  });

  // WebRTC signaling relays
  socket.on("webrtc-offer", (roomId, payload) => socket.to(roomId).emit("webrtc-offer", payload));
  socket.on("webrtc-answer", (roomId, payload) => socket.to(roomId).emit("webrtc-answer", payload));
  socket.on("webrtc-candidate", (roomId, candidate) => socket.to(roomId).emit("webrtc-candidate", candidate));

  socket.on("disconnect", () => {
    if (user && user.id) {
      const set = userSockets.get(user.id);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) userSockets.delete(user.id);
      }
    }
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

// expose io and userSockets to routes
app.locals.io = io;
app.locals.userSockets = userSockets;

// ------------------ Conditional route loading ------------------
const loadRouteIfExists = async (relativePath) => {
  try {
    const fullPath = path.join(__dirname, relativePath);
    if (!existsSync(fullPath)) {
      console.warn(`⚠️ Route not found, skipping: ${relativePath}`);
      return null;
    }
    const mod = await import(`file://${fullPath}`);
    return mod.default || null;
  } catch (err) {
    console.error("Failed to load route", relativePath, err);
    return null;
  }
};

(async () => {
  const authRoutes = await loadRouteIfExists("./routes/auth.js");
  const teacherRoutes = await loadRouteIfExists("./routes/teacher.js");
  const studentRoutes = await loadRouteIfExists("./routes/student.js");
  const bookingRoutes = await loadRouteIfExists("./routes/booking.js");
  const liveChatRoutes = await loadRouteIfExists("./routes/liveChat.js"); // new
  const notificationRoutes = await loadRouteIfExists("./routes/notifications.js");
  const studyMaterialRoutes = await loadRouteIfExists("./routes/studyMaterials.js");

  if (authRoutes) app.use("/api/auth", authRoutes);
  if (teacherRoutes) app.use("/api/teacher", teacherRoutes);
  if (studentRoutes) app.use("/api/student", studentRoutes);
  if (bookingRoutes) app.use("/api/booking", bookingRoutes);
  if (liveChatRoutes) app.use("/api/live-chat", liveChatRoutes); // new route mounted
  if (notificationRoutes) app.use("/api/notifications", notificationRoutes);
  if (studyMaterialRoutes) app.use("/api/study-materials", studyMaterialRoutes);

  // health
  app.get("/api/health", (req, res) => {
    res.json({ status: "OK", mongo: mongoose.connection.readyState === 1 ? "Connected" : "Disconnected" });
  });

  // generic 404 for /api/*
  app.use("/api/*", (req, res) => res.status(404).json({ success: false, message: "API endpoint not found" }));

  // global error handler
  app.use((err, req, res, next) => {
    console.error("Unhandled error:", err);
    res.status(500).json({ success: false, message: "Internal server error" });
  });

  httpServer.listen(PORT, () => {
    console.log(`\n🚀 Backend + Socket.IO running on http://localhost:${PORT}`);
  });
})();
