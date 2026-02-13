// frontend/src/socket.ts
import { io, Socket } from "socket.io-client";

let socket: Socket | null = null;

/**
 * Connect to socket.io server.
 * Make sure your backend and FRONTEND_ORIGIN (CORS) allow credentials.
 */
export function connectSocket() {
  if (socket && socket.connected) return socket;

  socket = io(undefined as any, {
    // omit URL to connect to current host+port (use proxy during dev or set VITE_API_URL)
    path: "/socket.io",
    withCredentials: true,
  });

  socket.on("connect", () => {
    console.log("socket connected", socket?.id);
  });

  socket.on("disconnect", (reason) => {
    console.log("socket disconnected", reason);
  });

  socket.on("connect_error", (err) => {
    console.error("socket connect_error", err);
  });

  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

// Room management
export function joinRoom(roomId: string) {
  if (!socket) connectSocket();
  socket?.emit("join-room", roomId);
}

export function leaveRoom(roomId: string) {
  socket?.emit("leave-room", roomId);
}

// Chat
export function sendChatMessage(roomId: string, payload: { text: string; senderName?: string; senderId?: string; senderModel?: string; metadata?: any }) {
  socket?.emit("chat-message", roomId, payload);
}

// Signaling (WebRTC)
export function sendOffer(roomId: string, offer: any) {
  socket?.emit("webrtc-offer", roomId, offer);
}
export function sendAnswer(roomId: string, answer: any) {
  socket?.emit("webrtc-answer", roomId, answer);
}
export function sendCandidate(roomId: string, candidate: any) {
  socket?.emit("webrtc-candidate", roomId, candidate);
}

// Event registration helpers
export function onChatMessage(handler: (msg: any) => void) {
  socket?.on("chat-message", handler);
}
export function offChatMessage(handler: (msg: any) => void) {
  socket?.off("chat-message", handler);
}

export function onOffer(handler: (payload: any) => void) {
  socket?.on("webrtc-offer", handler);
}
export function onAnswer(handler: (payload: any) => void) {
  socket?.on("webrtc-answer", handler);
}
export function onCandidate(handler: (payload: any) => void) {
  socket?.on("webrtc-candidate", handler);
}
