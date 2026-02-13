// backend/routes/liveChat.js
import express from "express";
import mongoose from "mongoose";
import ChatMessage from "../models/ChatMessage.js";

const router = express.Router();

const isMongoDBAvailable = () => {
  try { return mongoose.connection.readyState === 1; } catch { return false; }
}

// GET messages for a room (chronological)
router.get("/room/:roomId/messages", async (req, res) => {
  try {
    const { roomId } = req.params;
    if (!roomId) return res.status(400).json({ message: "roomId required" });
    if (!isMongoDBAvailable()) return res.status(503).json({ message: "Database not available" });

    const messages = await ChatMessage.find({ roomId })
      .sort({ createdAt: 1 })
      .limit(1000)
      .lean();

    res.json({ roomId, messages });
  } catch (err) {
    console.error("Error fetching chat messages:", err);
    res.status(500).json({ message: "Failed to fetch messages" });
  }
});

export default router;
