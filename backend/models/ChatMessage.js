// backend/models/ChatMessage.js
import mongoose from "mongoose";

const ChatMessageSchema = new mongoose.Schema({
  roomId: { type: String, required: true, index: true }, // bookingId / room identifier
  senderId: { type: mongoose.Schema.Types.ObjectId, refPath: 'senderModel', default: null },
  senderModel: { type: String, enum: ['Student', 'Teacher', null], default: null },
  senderName: { type: String, required: true },
  text: { type: String, required: true },
  metadata: { type: Object, default: {} },
  createdAt: { type: Date, default: Date.now }
}, {
  versionKey: false
});

ChatMessageSchema.index({ roomId: 1, createdAt: -1 });

export default mongoose.models.ChatMessage || mongoose.model('ChatMessage', ChatMessageSchema);
