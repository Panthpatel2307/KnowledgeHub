// backend/routes/booking.js
import express from "express";
import Booking from "../models/Booking.js";
import Teacher from "../models/Teacher.js";
import Student from "../models/Student.js";
import Notification from "../models/Notification.js";

const router = express.Router();

const requireAuth = (req, res, next) => {
  if (!req.session || !req.session.user) return res.status(401).json({ message: "Unauthorized" });
  next();
};

router.post("/book", requireAuth, async (req, res) => {
  try {
    const { teacherId, subject, message, scheduledDate } = req.body;
    const sessionUser = req.session.user;
    if (sessionUser.role !== "student") return res.status(403).json({ message: "Only students can book" });

    const teacher = await Teacher.findById(teacherId);
    if (!teacher) return res.status(404).json({ message: "Teacher not found" });

    const booking = new Booking({
      teacherId,
      studentId: sessionUser.id,
      subject,
      message,
      status: "pending",
      startTime: scheduledDate ? new Date(scheduledDate) : new Date(),
      createdAt: new Date(),
    });
    await booking.save();

    // save notification
    try {
      await Notification.create({
        userId: teacher._id,
        type: "booking_request",
        title: "New booking request",
        message: `New booking request for ${subject}`,
        relatedId: booking._id,
      });
    } catch (e) { console.error("Notification save failed", e); }

    // targeted emit to teacher sockets
    try {
      const io = req.app.locals.io;
      const userSockets = req.app.locals.userSockets;
      const teacherIdStr = teacher._id.toString();
      const sset = userSockets.get(teacherIdStr);
      if (sset && sset.size > 0) {
        for (const sid of sset) {
          io.to(sid).emit("booking-request", {
            bookingId: booking._id.toString(),
            teacherId: teacherIdStr,
            studentId: sessionUser.id,
            subject: booking.subject,
            startTime: booking.startTime
          });
        }
      } else {
        console.log("Teacher offline — notification stored.");
      }
    } catch (e) {
      console.error("Emit booking-request failed", e);
    }

    return res.status(201).json({ booking });
  } catch (err) {
    console.error("Create booking error:", err);
    return res.status(500).json({ message: "Server error" });
  }
});

router.get("/student/bookings", requireAuth, async (req, res) => {
  try {
    if (req.session.user.role !== "student") return res.status(403).json({ message: "Only students" });
    const bookings = await Booking.find({ studentId: req.session.user.id }).sort({ createdAt: -1 }).lean();
    return res.json({ bookings });
  } catch (err) { console.error(err); return res.status(500).json({ message: "Server error" }); }
});

router.get("/teacher/requests", requireAuth, async (req, res) => {
  try {
    if (req.session.user.role !== "teacher") return res.status(403).json({ message: "Only teachers" });
    const requests = await Booking.find({ teacherId: req.session.user.id }).populate("studentId", "fullName email").sort({ createdAt: -1 }).lean();
    return res.json({ requests });
  } catch (err) { console.error(err); return res.status(500).json({ message: "Server error" }); }
});

router.put("/:id/confirm", requireAuth, async (req, res) => {
  try {
    if (req.session.user.role !== "teacher") return res.status(403).json({ message: "Only teachers" });
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.teacherId.toString() !== req.session.user.id) return res.status(403).json({ message: "Forbidden" });

    booking.status = "confirmed";
    booking.meetingLink = booking.meetingLink || `${process.env.FRONTEND_ORIGIN || ""}/meeting/${booking._id}`;
    await booking.save();

    try {
      await Notification.create({
        userId: booking.studentId,
        type: "booking_confirmed",
        title: "Booking confirmed",
        message: `Your booking for ${booking.subject} was confirmed`,
        relatedId: booking._id,
      });
    } catch (e) { console.error("Notification save failed", e); }

    try {
      const io = req.app.locals.io;
      const userSockets = req.app.locals.userSockets;
      const studentIdStr = booking.studentId.toString();
      const sset = userSockets.get(studentIdStr);
      if (sset && sset.size > 0) {
        for (const sid of sset) {
          io.to(sid).emit("booking-confirmed", {
            bookingId: booking._id.toString(),
            teacherId: booking.teacherId.toString(),
            studentId: studentIdStr,
            meetingLink: booking.meetingLink
          });
        }
      } else {
        console.log("Student offline — notification saved.");
      }
    } catch (e) { console.error("Emit booking-confirmed failed", e); }

    return res.json({ booking });
  } catch (err) { console.error(err); return res.status(500).json({ message: "Server error" }); }
});

router.put("/:id/reject", requireAuth, async (req, res) => {
  try {
    if (req.session.user.role !== "teacher") return res.status(403).json({ message: "Only teachers" });
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.teacherId.toString() !== req.session.user.id) return res.status(403).json({ message: "Forbidden" });

    booking.status = "rejected";
    await booking.save();

    try {
      await Notification.create({
        userId: booking.studentId,
        type: "booking_rejected",
        title: "Booking rejected",
        message: `Your booking for ${booking.subject} was rejected`,
        relatedId: booking._id,
      });
    } catch (e) {}

    try {
      const io = req.app.locals.io;
      const userSockets = req.app.locals.userSockets;
      const studentIdStr = booking.studentId.toString();
      const sset = userSockets.get(studentIdStr);
      if (sset && sset.size > 0) {
        for (const sid of sset) {
          io.to(sid).emit("booking-rejected", {
            bookingId: booking._id.toString(),
            teacherId: booking.teacherId.toString(),
            studentId: studentIdStr,
          });
        }
      }
    } catch (e) { console.error("Emit booking-rejected failed", e); }

    return res.json({ booking });
  } catch (err) { console.error(err); return res.status(500).json({ message: "Server error" }); }
});

router.delete("/:id", requireAuth, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    const userId = req.session.user.id;
    const role = req.session.user.role;
    if (role === "student" && booking.studentId.toString() !== userId) return res.status(403).json({ message: "Forbidden" });
    if (role === "teacher" && booking.teacherId.toString() !== userId) return res.status(403).json({ message: "Forbidden" });

    await Booking.deleteOne({ _id: booking._id });
    return res.json({ message: "Booking deleted" });
  } catch (err) { console.error(err); return res.status(500).json({ message: "Server error" }); }
});

router.put("/:id/complete", requireAuth, async (req, res) => {
  try {
    if (req.session.user.role !== "teacher") return res.status(403).json({ message: "Only teachers" });
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.teacherId.toString() !== req.session.user.id) return res.status(403).json({ message: "Forbidden" });

    booking.status = "completed";
    booking.sessionNotes = req.body.sessionNotes || booking.sessionNotes;
    booking.isCompleted = true;
    booking.completedAt = new Date();
    await booking.save();

    try {
      await Notification.create({
        userId: booking.studentId,
        type: "session_completed",
        title: "Session completed",
        message: `Your ${booking.subject} session has been completed. Please provide feedback.`,
        relatedId: booking._id,
      });
    } catch (e) { console.error("Notification save failed", e); }

    try {
      const io = req.app.locals.io;
      const userSockets = req.app.locals.userSockets;
      const studentIdStr = booking.studentId.toString();
      const sset = userSockets.get(studentIdStr);
      if (sset && sset.size > 0) {
        for (const sid of sset) {
          io.to(sid).emit("session-completed", {
            bookingId: booking._id.toString(),
            teacherId: booking.teacherId.toString(),
            studentId: studentIdStr,
          });
        }
      }
    } catch (e) { console.error("Emit session-completed failed", e); }

    return res.json({ booking });
  } catch (err) { console.error(err); return res.status(500).json({ message: "Server error" }); }
});

router.get("/recordings", requireAuth, async (req, res) => {
  try {
    const userId = req.session.user.id;
    const recs = await Booking.find({ $or: [{ studentId: userId }, { teacherId: userId }], recordingUrl: { $exists: true, $ne: null } }).sort({ completedAt: -1 }).lean();
    return res.json({ recordings: recs });
  } catch (err) { console.error(err); return res.status(500).json({ message: "Server error" }); }
});

export default router;
