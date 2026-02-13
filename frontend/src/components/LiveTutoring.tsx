// frontend/src/components/LiveTutoring.tsx
import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { connectSocket, joinRoom, leaveRoom, sendChatMessage, onChatMessage, offChatMessage, sendOffer, sendAnswer, sendCandidate, onOffer, onAnswer, onCandidate } from "../Socket";
import { motion } from "framer-motion";

const API_BASE_URL = import.meta.env.VITE_API_URL || "";

interface Teacher { _id: string; fullName: string; email: string; subjects?: string[]; avatarUrl?: string; availability?: string; }
interface Booking { _id: string; teacherId: string; studentId?: any; meetingLink?: string; startTime?: string; status?: string; subject?: string; message?: string; }

const LiveTutoring: React.FC = () => {
  const { bookingId } = useParams<{ bookingId?: string }>();
  const navigate = useNavigate();
  const [userRole, setUserRole] = useState<"student" | "teacher" | null>(null);
  const [tutors, setTutors] = useState<Teacher[]>([]);
  const [myBookings, setMyBookings] = useState<Booking[]>([]);
  const [activeView, setActiveView] = useState<"booking"|"video-chat"|"recordings">("booking");

  // video/chat state
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  const [isVideoOn, setIsVideoOn] = useState(false);
  const [isAudioOn, setIsAudioOn] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const chatRef = useRef<HTMLDivElement | null>(null);

  const [currentBooking, setCurrentBooking] = useState<Booking | null>(null);

  // Detect user role
  useEffect(() => {
    const detectRole = async () => {
      try {
        const studentRes = await fetch(`${API_BASE_URL}/api/student/dashboard/data`, { credentials: "include" });
        if (studentRes.ok) {
          setUserRole("student");
          return;
        }
        const teacherRes = await fetch(`${API_BASE_URL}/api/teacher/dashboard/data`, { credentials: "include" });
        if (teacherRes.ok) {
          setUserRole("teacher");
          return;
        }
      } catch (err) {
        console.error("Role detection error:", err);
      }
    };
    detectRole();
  }, []);

  useEffect(() => {
    connectSocket();
    
    // Register handlers once
    onChatMessage(handleIncomingChat);
    onOffer(handleIncomingOffer);
    onAnswer(handleIncomingAnswer);
    onCandidate(handleIncomingCandidate);
    
    return () => {
      // cleanup socket handlers on unmount
      offChatMessage(handleIncomingChat);
      // Note: Socket.IO doesn't have offOffer/offAnswer/offCandidate in our implementation
      // They are handled by the socket instance itself
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // fetch tutors & bookings based on role
  useEffect(() => {
    if (!userRole) return;
    if (userRole === "student") {
      fetchTutors();
    }
    fetchMyBookings();
  }, [userRole]);

  // Handle bookingId from URL - auto-start video chat
  useEffect(() => {
    if (bookingId && userRole && myBookings.length > 0 && !currentBooking) {
      const booking = myBookings.find(b => b._id === bookingId);
      if (booking && booking.status === "confirmed") {
        // Only start if not already in a call
        handleStartVideoChat(booking);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingId, userRole, myBookings.length]);

  const fetchTutors = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/teacher/all`, { credentials: "include" });
      const data = await res.json();
      setTutors(data.teachers || []);
    } catch (err) {
      console.error("fetch tutors", err);
    }
  };

  const fetchMyBookings = async () => {
    if (!userRole) return;
    try {
      let res;
      if (userRole === "student") {
        res = await fetch(`${API_BASE_URL}/api/booking/student/bookings`, { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        setMyBookings(data.bookings || []);
      } else if (userRole === "teacher") {
        res = await fetch(`${API_BASE_URL}/api/booking/teacher/requests`, { credentials: "include" });
        if (!res.ok) return;
        const data = await res.json();
        setMyBookings(data.requests || []);
      }
    } catch (err) {
      console.error("fetch bookings", err);
    }
  };

  // Load chat history helper
  const loadChatHistory = async (bookingId: string) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/live-chat/room/${bookingId}/messages`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        setChatMessages(data.messages || []);
      }
    } catch (err) {
      console.error("load chat history", err);
      setChatMessages([]);
    }
  };

  // join room, load history, create pc if necessary
  const handleStartVideoChat = async (booking: Booking) => {
    try {
      // Don't start if already in a call
      if (currentBooking && currentBooking._id === booking._id && activeView === "video-chat") {
        console.log("Already in this video chat session");
        return;
      }

      setCurrentBooking(booking);
      setActiveView("video-chat");
      setChatMessages([]);
      
      // join socket room
      joinRoom(booking._id);
      console.log("Joined room:", booking._id);
      
      // load message history
      await loadChatHistory(booking._id);

      // Handlers are already registered in useEffect, no need to register again

      // create RTCPeerConnection and attempt to get media for local preview
      await startLocalStream(true, true);
      await setupPeerConnection(booking._id);
    } catch (err) {
      console.error("Error starting video chat:", err);
      alert("Failed to start video chat. Please try again.");
    }
  };

  const handleEndCall = () => {
    if (currentBooking) leaveRoom(currentBooking._id);
    // cleanup pc and streams
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(t => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setIsConnected(false);
    setIsAudioOn(false);
    setIsVideoOn(false);
    setActiveView("booking");
    setCurrentBooking(null);

    // remove socket handlers
    offChatMessage(handleIncomingChat);
  };

  // media helpers
  async function startLocalStream(video = true, audio = true) {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: video ? { facingMode: "user" } : false, audio });
      localStreamRef.current = s;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = s;
        await localVideoRef.current.play().catch(()=>{});
      }
      setIsVideoOn(!!video);
      setIsAudioOn(!!audio);
    } catch (err:any) {
      console.error("startLocalStream error", err);
      alert("Unable to access camera/microphone. Check permissions.");
      setIsVideoOn(false);
      setIsAudioOn(false);
    }
  }


  // toggle video / audio tracks
  const toggleVideo = async () => {
    if (!localStreamRef.current) {
      await startLocalStream(true, isAudioOn);
      // add tracks to PC if exists
      const pc = pcRef.current;
      const stream = localStreamRef.current;
      if (pc && stream) {
        (stream as MediaStream).getTracks().forEach((track: MediaStreamTrack) => {
          pc.addTrack(track, stream as MediaStream);
        });
      }
      return;
    }
    localStreamRef.current.getVideoTracks().forEach(t => t.enabled = !t.enabled);
    setIsVideoOn(localStreamRef.current.getVideoTracks().some(t => t.enabled));
  };

  const toggleAudio = async () => {
    if (!localStreamRef.current) {
      await startLocalStream(isVideoOn, true);
      const pc = pcRef.current;
      const stream = localStreamRef.current;
      if (pc && stream) {
        (stream as MediaStream).getTracks().forEach((track: MediaStreamTrack) => {
          pc.addTrack(track, stream as MediaStream);
        });
      }
      return;
    }
    localStreamRef.current.getAudioTracks().forEach(t => t.enabled = !t.enabled);
    setIsAudioOn(localStreamRef.current.getAudioTracks().some(t => t.enabled));
  };

  // PeerConnection & signaling
  async function setupPeerConnection(roomId: string) {
    if (pcRef.current) return;
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
    });
    pcRef.current = pc;

    // forward local tracks
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => pc.addTrack(track, localStreamRef.current!));
    }

    pc.ontrack = (ev) => {
      const [remoteStream] = ev.streams;
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        remoteVideoRef.current.play().catch(()=>{});
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        sendCandidate(roomId, ev.candidate);
        console.log("ICE candidate sent:", ev.candidate.type);
      } else {
        console.log("ICE gathering complete");
      }
    };

    // Handle connection state changes
    pc.onconnectionstatechange = () => {
      console.log("Connection state:", pc.connectionState);
      if (pc.connectionState === "connected") {
        setIsConnected(true);
      } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
        setIsConnected(false);
      }
    };

    // Signaling logic: Student initiates, teacher responds
    // We'll attempt to detect role from server-side session by calling /api/auth/me
    try {
      const meRes = await fetch("/api/auth/me", { credentials: "include" });
      if (meRes.ok) {
        const data = await meRes.json();
        const role = data.user?.role;
        if (role === "student") {
          // Student creates and sends offer
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendOffer(roomId, offer);
          console.log("Student: offer sent");
        } else if (role === "teacher") {
          // Teacher waits for offer from student
          console.log("Teacher: waiting for offer from student...");
        }
      } else {
        console.warn("cannot determine role for signaling");
      }
    } catch (err) {
      console.error("role detection error", err);
    }

    setIsConnected(true);
  }

  // Incoming socket handlers
  async function handleIncomingOffer(payload: any) {
    try {
      // Extract bookingId from payload or use current booking
      const roomId = payload?.bookingId || currentBooking?._id || bookingId || "";
      if (!roomId) {
        console.error("No bookingId in offer payload");
        return;
      }

      // If we don't have current booking set, try to find it
      if (!currentBooking && myBookings.length > 0) {
        const booking = myBookings.find(b => b._id === roomId);
        if (booking) {
          setCurrentBooking(booking);
          setActiveView("video-chat");
          await loadChatHistory(roomId);
          joinRoom(roomId);
        }
      }

      // Setup peer connection if not exists
      if (!pcRef.current) {
        await startLocalStream(true, true);
        await setupPeerConnection(roomId);
        // Wait a bit for peer connection to be ready
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      
      const pc = pcRef.current;
      if (!pc) {
        console.error("Peer connection not available");
        return;
      }

      // Check if we already have a remote description (avoid duplicate processing)
      if (pc.remoteDescription) {
        console.log("Already have remote description, ignoring duplicate offer");
        return;
      }

      // Handle the offer - it might be the SDP object directly or nested
      const offerSdp = payload.sdp || payload.offer || payload;
      await pc.setRemoteDescription(new RTCSessionDescription(offerSdp));
      
      // Create and send answer
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendAnswer(roomId, answer);
      console.log("Teacher: answer sent for room", roomId);
    } catch (err) {
      console.error("handleIncomingOffer error", err);
      // Try to recover by resetting peer connection
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
    }
  }

  async function handleIncomingAnswer(payload: any) {
    try {
      if (!pcRef.current) {
        console.warn("Received answer but no peer connection exists");
        return;
      }
      
      // Handle answer - it might be the SDP object directly or nested
      const answerSdp = payload.sdp || payload.answer || payload;
      
      // Check if we already have a remote description
      if (pcRef.current.remoteDescription) {
        console.log("Already have remote description, updating with answer");
      }
      
      await pcRef.current.setRemoteDescription(new RTCSessionDescription(answerSdp));
      console.log("Student: answer processed");
    } catch (err) {
      console.error("handleIncomingAnswer error", err);
    }
  }

  function handleIncomingCandidate(candidate: any) {
    try {
      if (!pcRef.current) {
        console.warn("Received ICE candidate but no peer connection exists");
        return;
      }
      
      // Handle candidate - it might be nested or direct
      const iceCandidate = candidate.candidate || candidate;
      if (iceCandidate) {
        pcRef.current.addIceCandidate(new RTCIceCandidate(iceCandidate))
          .catch(e => console.error("addIceCandidate failed", e));
      }
    } catch (err) {
      console.error("handleIncomingCandidate error", err);
    }
  }

  function handleIncomingChat(msg: any) {
    setChatMessages(prev => [...prev, msg]);
    // scroll
    setTimeout(() => {
      if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }, 50);
  }

  const sendMessage = async () => {
    if (!newMessage.trim() || !currentBooking) return;
    const payload = { text: newMessage.trim() };
    sendChatMessage(currentBooking._id, payload);
    // show as outgoing immediately (server will also broadcast back)
    setChatMessages(prev => [...prev, { senderName: "You", text: newMessage.trim(), createdAt: new Date() }]);
    setNewMessage("");
  };

  // Teacher actions
  const handleAcceptBooking = async (booking: Booking) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/booking/${booking._id}/confirm`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to accept");
      await fetchMyBookings();
      alert("Booking accepted! Both you and the student can now join the meeting.");
    } catch (e: any) {
      console.error("acceptBooking error:", e);
      alert(e.message || "Error");
    }
  };

  const handleRejectBooking = async (booking: Booking) => {
    if (!confirm("Are you sure you want to reject this booking?")) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/booking/${booking._id}/reject`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to reject");
      fetchMyBookings();
      alert("Booking rejected");
    } catch (e: any) {
      console.error("rejectBooking error:", e);
      alert(e.message || "Error");
    }
  };

  // Booking modal state
  const [showBookingModal, setShowBookingModal] = useState(false);
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);
  const [bookingSubject, setBookingSubject] = useState("");
  const [bookingMessage, setBookingMessage] = useState("");
  const [scheduledDate, setScheduledDate] = useState("");

  // Student booking function
  const handleBookTeacher = (teacher: Teacher) => {
    if (userRole !== "student") return;
    setSelectedTeacher(teacher);
    setBookingSubject(teacher.subjects?.[0] || "");
    setBookingMessage("");
    setScheduledDate("");
    setShowBookingModal(true);
  };

  const submitBooking = async () => {
    if (!selectedTeacher || !bookingSubject) {
      alert("Please select a subject");
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/booking/book`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teacherId: selectedTeacher._id,
          subject: bookingSubject,
          message: bookingMessage,
          scheduledDate: scheduledDate || null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Booking failed");
      setShowBookingModal(false);
      fetchMyBookings();
      alert("Booking request sent! The teacher will be notified.");
    } catch (e: any) {
      console.error("submitBooking error:", e);
      alert(e.message || "Error");
    }
  };

  // UI rendering
  if (!userRole) {
    return <div className="text-center mt-10">Loading...</div>;
  }

  return (
    <div className="min-h-screen bg-gray-50 py-10 px-6">
      {activeView === "booking" && (
        <div className="max-w-6xl mx-auto">
          {userRole === "student" && (
            <>
              <h1 className="text-3xl font-bold mb-6">Available Tutors</h1>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {tutors.map(t => (
                  <motion.div key={t._id} className="bg-white p-6 rounded-lg shadow" initial={{opacity:0}} animate={{opacity:1}}>
                    <h3 className="font-semibold">{t.fullName}</h3>
                    <p className="text-sm text-gray-500">{t.email}</p>
                    {t.subjects && t.subjects.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {t.subjects.map(s => (
                          <span key={s} className="px-2 py-1 bg-indigo-50 text-indigo-700 text-xs rounded">{s}</span>
                        ))}
                      </div>
                    )}
                    <div className="mt-4 flex gap-2">
                      <button onClick={() => handleBookTeacher(t)} className="bg-indigo-600 text-white px-3 py-2 rounded hover:bg-indigo-700">Book Session</button>
                    </div>
                  </motion.div>
                ))}
              </div>
            </>
          )}

          <h2 className="text-2xl mt-10 mb-4">
            {userRole === "student" ? "My Bookings" : "Booking Requests"}
          </h2>
          <div className="space-y-4">
            {myBookings.length === 0 ? (
              <div className="text-gray-500 text-center py-8">
                {userRole === "student" ? "No bookings yet" : "No booking requests"}
              </div>
            ) : (
              myBookings.map((b: any) => (
                <div key={b._id} className="bg-white p-4 rounded shadow flex justify-between items-center">
                  <div>
                    <div className="font-semibold">{b.subject}</div>
                    {userRole === "teacher" && b.studentId && (
                      <div className="text-sm text-gray-600">
                        Student: {b.studentId.fullName || b.studentId.email || "Unknown"}
                      </div>
                    )}
                    <div className="text-sm text-gray-500">
                      Status: <span className={`px-2 py-1 rounded text-xs ${
                        b.status === "confirmed" ? "bg-green-100 text-green-800" :
                        b.status === "pending" ? "bg-yellow-100 text-yellow-800" :
                        "bg-gray-100 text-gray-800"
                      }`}>{b.status}</span>
                    </div>
                    {b.message && <div className="text-sm text-gray-600 mt-1 italic">"{b.message}"</div>}
                  </div>
                  <div className="flex gap-2">
                    {userRole === "student" && b.status === "confirmed" && (
                      <button 
                        onClick={() => {
                          navigate(`/student/live/${b._id}`);
                          handleStartVideoChat(b);
                        }} 
                        className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-semibold"
                      >
                        🎥 Join Meeting
                      </button>
                    )}
                    {userRole === "teacher" && b.status === "pending" && (
                      <>
                        <button onClick={() => handleAcceptBooking(b)} className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-semibold">✓ Accept</button>
                        <button onClick={() => handleRejectBooking(b)} className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg font-semibold">✗ Reject</button>
                      </>
                    )}
                    {userRole === "teacher" && b.status === "confirmed" && (
                      <button 
                        onClick={() => handleStartVideoChat(b)} 
                        className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-semibold"
                      >
                        🎥 Join Meeting
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeView === "video-chat" && currentBooking && (
        <div className="flex gap-4 max-w-6xl mx-auto bg-gray-900 rounded p-4">
          <div className="flex-1 relative">
            <div className="absolute top-4 left-4 z-20 text-white bg-black/40 px-3 py-1 rounded">
              {isConnected ? "LIVE" : "Connecting..."}
            </div>
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-[70vh] object-cover rounded-lg bg-black" />

            {/* local preview */}
            <video ref={localVideoRef} autoPlay muted playsInline className="w-40 h-28 rounded-lg absolute bottom-4 right-4 object-cover border-2 border-white" />
            <div className="absolute bottom-6 left-1/2 transform -translate-x-1/2 flex gap-3 z-30">
              <button onClick={toggleAudio} className={`px-4 py-2 rounded-full ${isAudioOn ? 'bg-gray-700 text-white' : 'bg-red-600 text-white'}`}>{isAudioOn ? "🎤 Mic On" : "🔇 Mic Off"}</button>
              <button onClick={toggleVideo} className={`px-4 py-2 rounded-full ${isVideoOn ? 'bg-gray-700 text-white' : 'bg-red-600 text-white'}`}>{isVideoOn ? "📹 Cam On" : "📷 Cam Off"}</button>
              <button onClick={() => { /* screen share: implement if needed */ alert("Screen share not implemented in this demo"); }} className="px-4 py-2 rounded-full bg-gray-700 text-white">🖥️ Share</button>
              <button onClick={handleEndCall} className="px-4 py-2 rounded-full bg-red-600 text-white">End Call</button>
            </div>
          </div>

          {/* Chat column */}
          <div className="w-80 bg-gray-800 text-white rounded p-3 flex flex-col">
            <div className="text-lg font-semibold mb-2">Chat</div>
            <div ref={chatRef} className="flex-1 overflow-y-auto space-y-2 mb-2">
              {chatMessages.map((m, i) => (
                <div key={i} className="space-y-1">
                  <div className="text-xs text-gray-300">{m.senderName || m.senderName === "You" ? m.senderName : (m.sender || "System")}</div>
                  <div className={`p-2 rounded ${m.senderName === "You" ? "bg-blue-600 self-end" : "bg-gray-700"}`}>{m.text}</div>
                  <div className="text-xs text-gray-500">{m.createdAt ? new Date(m.createdAt).toLocaleTimeString() : ""}</div>
                </div>
              ))}
            </div>

            <div className="flex gap-2">
              <input className="flex-1 rounded px-3 py-2 text-black" value={newMessage} onChange={e => setNewMessage(e.target.value)} onKeyDown={e => e.key === "Enter" && sendMessage()} placeholder="Type a message..." />
              <button onClick={sendMessage} className="bg-blue-600 px-3 py-2 rounded">Send</button>
            </div>
          </div>
        </div>
      )}

      {/* Booking Modal for Students */}
      {showBookingModal && selectedTeacher && userRole === "student" && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-md mx-4">
            <h3 className="text-xl font-bold text-gray-900 mb-4">Book {selectedTeacher.fullName}</h3>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Subject *</label>
                <select
                  value={bookingSubject}
                  onChange={(e) => setBookingSubject(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">Select a subject</option>
                  {selectedTeacher.subjects?.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Message (optional)</label>
                <textarea
                  value={bookingMessage}
                  onChange={(e) => setBookingMessage(e.target.value)}
                  placeholder="Describe what you need help with..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500"
                  rows={3}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Preferred Date & Time (optional)</label>
                <input
                  type="datetime-local"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  min={new Date().toISOString().slice(0, 16)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500"
                />
                <p className="text-xs text-gray-500 mt-1">Leave empty for immediate booking</p>
              </div>
            </div>
            
            <div className="flex gap-3 mt-6">
              <button 
                onClick={submitBooking} 
                className="flex-1 bg-indigo-600 text-white py-2 px-4 rounded-lg hover:bg-indigo-700 transition font-semibold"
              >
                Send Request
              </button>
              <button 
                onClick={() => setShowBookingModal(false)} 
                className="flex-1 bg-gray-200 text-gray-700 py-2 px-4 rounded-lg hover:bg-gray-300 transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LiveTutoring;
