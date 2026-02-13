// backend/models/LiveChat.js
import mongoose from "mongoose";

const LiveChatSchema = new mongoose.Schema({
  roomId: { type: String, required: true },            // bookingId used as roomId
  senderId: { type: mongoose.Schema.Types.ObjectId, refPath: "senderModel", required: false },
  senderModel: { type: String, enum: ["Teacher", "Student"], required: false },
  senderName: { type: String, required: true },
  text: { type: String, required: true },
  metadata: { type: Object, default: {} },
  createdAt: { type: Date, default: Date.now }
});

LiveChatSchema.index({ roomId: 1, createdAt: 1 });

export default mongoose.model("LiveChat", LiveChatSchema);
