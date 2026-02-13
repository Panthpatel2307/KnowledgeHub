import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  FaCheckCircle,
  FaTimesCircle,
  FaClock,
  FaVideo,
  FaLink,
  FaCheck,
  FaTimes,
  FaSpinner,
  FaFilter,
  FaBell,
  FaCalendarAlt,
  FaUser,
  FaBook,
  FaExclamationCircle,
} from "react-icons/fa";

// Use Vite proxy in dev; override with VITE_API_URL in prod if needed
const API_BASE_URL = import.meta.env.VITE_API_URL || "";

interface Booking {
  _id: string;
  studentId: {
    _id: string;
    fullName: string;
    email: string;
  };
  teacherId: string;
  subject: string;
  startTime: string;
  endTime?: string;
  status: "pending" | "confirmed" | "rejected" | "completed" | "cancelled";
  message?: string;
  meetingLink?: string;
  sessionNotes?: string;
  createdAt: string;
}

interface Notification {
  _id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  priority: string;
  createdAt: string;
  relatedId?: string;
}

type FilterStatus = "all" | "pending" | "confirmed" | "rejected" | "completed";

const TeacherBookingManagement: React.FC = () => {
  const navigate = useNavigate();

  // State Management
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [filteredBookings, setFilteredBookings] = useState<Booking[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [filterStatus, setFilterStatus] = useState<FilterStatus>("all");

  // Modal States
  const [showAcceptModal, setShowAcceptModal] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);

  // Form States
  const [meetingLink, setMeetingLink] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [sessionNotes, setSessionNotes] = useState("");

  // Auto-dismiss messages
  useEffect(() => {
    if (success) {
      const timer = setTimeout(() => setSuccess(""), 5000);
      return () => clearTimeout(timer);
    }
  }, [success]);

  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => setError(""), 5000);
      return () => clearTimeout(timer);
    }
  }, [error]);

  // Filter bookings based on status
  useEffect(() => {
    if (filterStatus === "all") {
      setFilteredBookings(bookings);
    } else {
      setFilteredBookings(bookings.filter((b) => b.status === filterStatus));
    }
  }, [bookings, filterStatus]);

  // Fetch teacher's bookings
  const fetchBookings = useCallback(async () => {
    try {
      setError("");
      const res = await fetch(`${API_BASE_URL}/api/booking/teacher/requests`, {
        credentials: "include",
      });

      if (!res.ok) {
        throw new Error("Failed to fetch bookings");
      }

      const data = await res.json();
      setBookings(data.requests || []);
    } catch (err: any) {
      console.error("Error fetching bookings:", err);
      setError(err.message || "Failed to load bookings. Please try again later.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch notifications
  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/notifications`, {
        credentials: "include",
      });

      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
      }
    } catch (err) {
      console.error("Error fetching notifications:", err);
    }
  }, []);

  // Initial data fetch
  useEffect(() => {
    fetchBookings();
    fetchNotifications();

    // Refresh data every 30 seconds
    const interval = setInterval(() => {
      fetchBookings();
      fetchNotifications();
    }, 30000);

    return () => clearInterval(interval);
  }, [fetchBookings, fetchNotifications]);

  // Handle accept booking
  const handleAcceptBooking = (booking: Booking) => {
    setSelectedBooking(booking);
    setMeetingLink(booking.meetingLink || "");
    setError("");
    setSuccess("");
    setShowAcceptModal(true);
  };

  // Accept booking
  const acceptBooking = async () => {
    if (!selectedBooking) return;

    setActionLoading("accept");
    setError("");

    try {
      const res = await fetch(
        `${API_BASE_URL}/api/booking/${selectedBooking._id}/confirm`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ meetingLink: meetingLink || undefined }),
        }
      );

      const data = await res.json();

      if (res.ok) {
        setSuccess(
          "Booking accepted successfully! Student has been notified and can now join the session."
        );
        setShowAcceptModal(false);
        setSelectedBooking(null);
        setMeetingLink("");
        await fetchBookings();
        await fetchNotifications();
      } else {
        setError(data.message || "Failed to accept booking");
      }
    } catch (err: any) {
      console.error("Error accepting booking:", err);
      setError("Unable to reach server. Please try again later.");
    } finally {
      setActionLoading(null);
    }
  };

  // Handle reject booking
  const handleRejectBooking = (booking: Booking) => {
    setSelectedBooking(booking);
    setRejectReason("");
    setError("");
    setSuccess("");
    setShowRejectModal(true);
  };

  // Reject booking
  const rejectBooking = async () => {
    if (!selectedBooking) return;

    setActionLoading("reject");
    setError("");

    try {
      const res = await fetch(
        `${API_BASE_URL}/api/booking/${selectedBooking._id}/reject`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ reason: rejectReason || undefined }),
        }
      );

      const data = await res.json();

      if (res.ok) {
        setSuccess(
          "Booking rejected. Student has been notified that the teacher is not available and can book later."
        );
        setShowRejectModal(false);
        setSelectedBooking(null);
        setRejectReason("");
        await fetchBookings();
        await fetchNotifications();
      } else {
        setError(data.message || "Failed to reject booking");
      }
    } catch (err: any) {
      console.error("Error rejecting booking:", err);
      setError("Unable to reach server. Please try again later.");
    } finally {
      setActionLoading(null);
    }
  };

  // Handle complete session
  const handleCompleteSession = (booking: Booking) => {
    setSelectedBooking(booking);
    setSessionNotes(booking.sessionNotes || "");
    setError("");
    setSuccess("");
    setShowCompleteModal(true);
  };

  // Complete session
  const completeSession = async () => {
    if (!selectedBooking) return;

    setActionLoading("complete");
    setError("");

    try {
      const res = await fetch(
        `${API_BASE_URL}/api/booking/${selectedBooking._id}/complete`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ sessionNotes: sessionNotes || undefined }),
        }
      );

      const data = await res.json();

      if (res.ok) {
        setSuccess(
          "Session completed successfully! Student has been notified to provide feedback."
        );
        setShowCompleteModal(false);
        setSelectedBooking(null);
        setSessionNotes("");
        await fetchBookings();
        await fetchNotifications();
      } else {
        setError(data.message || "Failed to complete session");
      }
    } catch (err: any) {
      console.error("Error completing session:", err);
      setError("Unable to reach server. Please try again later.");
    } finally {
      setActionLoading(null);
    }
  };

  // Generate meeting link
  const generateMeetingLink = () => {
    const meetingId = Math.random().toString(36).substring(2, 15);
    const meetingUrl = `https://meet.google.com/${meetingId}`;
    setMeetingLink(meetingUrl);
  };

  // Get status color and icon
  const getStatusStyle = (status: string) => {
    switch (status) {
      case "pending":
        return {
          color: "bg-yellow-100 text-yellow-800 border-yellow-200",
          icon: <FaClock className="inline mr-1" />,
        };
      case "confirmed":
        return {
          color: "bg-green-100 text-green-800 border-green-200",
          icon: <FaCheckCircle className="inline mr-1" />,
        };
      case "rejected":
        return {
          color: "bg-red-100 text-red-800 border-red-200",
          icon: <FaTimesCircle className="inline mr-1" />,
        };
      case "completed":
        return {
          color: "bg-blue-100 text-blue-800 border-blue-200",
          icon: <FaCheck className="inline mr-1" />,
        };
      case "cancelled":
        return {
          color: "bg-gray-100 text-gray-800 border-gray-200",
          icon: <FaTimes className="inline mr-1" />,
        };
      default:
        return {
          color: "bg-gray-100 text-gray-800 border-gray-200",
          icon: null,
        };
    }
  };

  // Format date
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return {
      date: date.toLocaleDateString("en-US", {
        weekday: "short",
        year: "numeric",
        month: "short",
        day: "numeric",
      }),
      time: date.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };
  };

  // Get status counts
  const statusCounts = {
    all: bookings.length,
    pending: bookings.filter((b) => b.status === "pending").length,
    confirmed: bookings.filter((b) => b.status === "confirmed").length,
    rejected: bookings.filter((b) => b.status === "rejected").length,
    completed: bookings.filter((b) => b.status === "completed").length,
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50">
        <div className="text-center">
          <FaSpinner className="animate-spin text-4xl text-indigo-600 mx-auto mb-4" />
          <p className="text-gray-600">Loading bookings...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-bold text-indigo-700 mb-2">
            Booking Management
          </h1>
          <p className="text-gray-600">
            Manage your booking requests and live sessions
          </p>
        </div>

        {/* Success/Error Messages */}
        {success && (
          <div className="mb-6 bg-green-50 border-l-4 border-green-400 text-green-700 p-4 rounded-lg shadow-sm">
            <div className="flex items-center">
              <FaCheckCircle className="mr-2" />
              <p>{success}</p>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-6 bg-red-50 border-l-4 border-red-400 text-red-700 p-4 rounded-lg shadow-sm">
            <div className="flex items-center">
              <FaExclamationCircle className="mr-2" />
              <p>{error}</p>
            </div>
          </div>
        )}

        {/* Notifications Section */}
        {notifications.length > 0 && (
          <div className="mb-8 bg-white rounded-xl shadow-sm border border-gray-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-semibold text-gray-800 flex items-center">
                <FaBell className="mr-2 text-indigo-600" />
                Recent Notifications
              </h2>
              <span className="bg-indigo-100 text-indigo-800 text-xs font-semibold px-2.5 py-0.5 rounded-full">
                {notifications.filter((n) => !n.isRead).length} new
              </span>
            </div>
            <div className="space-y-3">
              {notifications.slice(0, 5).map((notification) => (
                <div
                  key={notification._id}
                  className={`p-4 rounded-lg border-l-4 ${
                    notification.isRead
                      ? "bg-gray-50 border-gray-200"
                      : "bg-blue-50 border-blue-400"
                  }`}
                >
                  <h3 className="font-semibold text-gray-800 mb-1">
                    {notification.title}
                  </h3>
                  <p className="text-sm text-gray-600">{notification.message}</p>
                  <p className="text-xs text-gray-500 mt-2">
                    {new Date(notification.createdAt).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Filter Tabs */}
        <div className="mb-6 bg-white rounded-xl shadow-sm border border-gray-200 p-4">
          <div className="flex items-center gap-2 flex-wrap">
            <FaFilter className="text-gray-600" />
            <span className="text-sm font-medium text-gray-700 mr-2">
              Filter by status:
            </span>
            {(
              [
                { key: "all", label: "All" },
                { key: "pending", label: "Pending" },
                { key: "confirmed", label: "Confirmed" },
                { key: "rejected", label: "Rejected" },
                { key: "completed", label: "Completed" },
              ] as { key: FilterStatus; label: string }[]
            ).map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setFilterStatus(key)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  filterStatus === key
                    ? "bg-indigo-600 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                {label} ({statusCounts[key]})
              </button>
            ))}
          </div>
        </div>

        {/* Bookings List */}
        <div className="space-y-4">
          {filteredBookings.length === 0 ? (
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-12 text-center">
              <FaCalendarAlt className="text-5xl text-gray-400 mx-auto mb-4" />
              <h3 className="text-xl font-semibold text-gray-900 mb-2">
                No bookings found
              </h3>
              <p className="text-gray-600">
                {filterStatus === "all"
                  ? "You don't have any booking requests yet."
                  : `No ${filterStatus} bookings at the moment.`}
              </p>
            </div>
          ) : (
            filteredBookings.map((booking) => {
              const statusStyle = getStatusStyle(booking.status);
              const { date, time } = formatDate(booking.startTime);

              return (
                <div
                  key={booking._id}
                  className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 hover:shadow-md transition-shadow"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    {/* Left Section - Student Info */}
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-12 h-12 bg-indigo-100 rounded-full flex items-center justify-center flex-shrink-0">
                          <FaUser className="text-indigo-600 text-xl" />
                        </div>
                        <div>
                          <h3 className="text-lg font-semibold text-gray-800">
                            {booking.studentId?.fullName || "Student"}
                          </h3>
                          <p className="text-sm text-gray-500">
                            {booking.studentId?.email || ""}
                          </p>
                        </div>
                      </div>

                      <div className="ml-15 space-y-2">
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                          <FaBook className="text-indigo-600" />
                          <span>
                            <span className="font-medium">Subject:</span>{" "}
                            {booking.subject || "General"}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                          <FaCalendarAlt className="text-indigo-600" />
                          <span>
                            <span className="font-medium">Date:</span> {date} at{" "}
                            {time}
                          </span>
                        </div>
                        {booking.message && (
                          <div className="mt-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
                            <p className="text-sm text-gray-700 italic">
                              <span className="font-medium">Message:</span> "
                              {booking.message}"
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right Section - Status & Actions */}
                    <div className="flex flex-col items-end gap-3">
                      <span
                        className={`px-4 py-2 rounded-full text-sm font-medium border ${statusStyle.color} flex items-center`}
                      >
                        {statusStyle.icon}
                        {booking.status.charAt(0).toUpperCase() +
                          booking.status.slice(1)}
                      </span>

                      {/* Action Buttons */}
                      <div className="flex gap-2 flex-wrap justify-end">
                        {booking.status === "pending" && (
                          <>
                            <button
                              onClick={() => handleAcceptBooking(booking)}
                              disabled={actionLoading !== null}
                              className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                            >
                              <FaCheckCircle />
                              Accept
                            </button>
                            <button
                              onClick={() => handleRejectBooking(booking)}
                              disabled={actionLoading !== null}
                              className="bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                            >
                              <FaTimesCircle />
                              Reject
                            </button>
                          </>
                        )}

                        {booking.status === "confirmed" && (
                          <>
                            <button
                              onClick={() =>
                                navigate(`/teacher/live/${booking._id}`, {
                                  state: { booking },
                                })
                              }
                              className="bg-indigo-600 text-white px-4 py-2 rounded-lg hover:bg-indigo-700 transition-colors flex items-center gap-2"
                            >
                              <FaVideo />
                              Start Live Session
                            </button>
                            {booking.meetingLink && (
                              <a
                                href={booking.meetingLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="bg-gray-600 text-white px-4 py-2 rounded-lg hover:bg-gray-700 transition-colors flex items-center gap-2"
                              >
                                <FaLink />
                                Meeting Link
                              </a>
                            )}
                            <button
                              onClick={() => handleCompleteSession(booking)}
                              disabled={actionLoading !== null}
                              className="bg-blue-600 text-white px-4 py-2 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                            >
                              <FaCheck />
                              Complete
                            </button>
                          </>
                        )}

                        {booking.status === "completed" && (
                          <div className="flex items-center gap-2 text-sm text-green-600 font-medium">
                            <FaCheckCircle />
                            Session Completed
                          </div>
                        )}

                        {booking.status === "rejected" && (
                          <div className="flex items-center gap-2 text-sm text-red-600 font-medium">
                            <FaTimesCircle />
                            Booking Rejected
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Accept Booking Modal */}
      {showAcceptModal && selectedBooking && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-xl">
            <h3 className="text-xl font-bold text-gray-900 mb-4">
              Accept Booking Request
            </h3>
            <div className="space-y-4">
              <div className="bg-blue-50 p-4 rounded-lg border border-blue-200">
                <p className="text-sm text-blue-800">
                  <strong>Student:</strong>{" "}
                  {selectedBooking.studentId?.fullName || "Student"}
                  <br />
                  <strong>Subject:</strong> {selectedBooking.subject}
                  <br />
                  <strong>Student Message:</strong>{" "}
                  {selectedBooking.message || "No message provided"}
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Meeting Link (Optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={meetingLink}
                    onChange={(e) => setMeetingLink(e.target.value)}
                    placeholder="https://meet.google.com/..."
                    className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent"
                  />
                  <button
                    onClick={generateMeetingLink}
                    className="bg-gray-600 text-white px-4 py-2 rounded-lg hover:bg-gray-700 transition-colors whitespace-nowrap"
                  >
                    Generate
                  </button>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Leave empty if you'll share the link later, or generate a
                  Google Meet link
                </p>
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={acceptBooking}
                disabled={actionLoading === "accept"}
                className="flex-1 bg-green-600 text-white py-2 px-4 rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {actionLoading === "accept" ? (
                  <>
                    <FaSpinner className="animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <FaCheckCircle />
                    Accept Booking
                  </>
                )}
              </button>
              <button
                onClick={() => {
                  setShowAcceptModal(false);
                  setSelectedBooking(null);
                  setMeetingLink("");
                }}
                disabled={actionLoading === "accept"}
                className="flex-1 bg-gray-200 text-gray-700 py-2 px-4 rounded-lg hover:bg-gray-300 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Booking Modal */}
      {showRejectModal && selectedBooking && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-xl">
            <h3 className="text-xl font-bold text-gray-900 mb-4">
              Reject Booking Request
            </h3>
            <div className="space-y-4">
              <div className="bg-red-50 p-4 rounded-lg border border-red-200">
                <p className="text-sm text-red-800">
                  <strong>Student:</strong>{" "}
                  {selectedBooking.studentId?.fullName || "Student"}
                  <br />
                  <strong>Subject:</strong> {selectedBooking.subject}
                  <br />
                  <strong>Student Message:</strong>{" "}
                  {selectedBooking.message || "No message provided"}
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Reason for Rejection (Optional)
                </label>
                <textarea
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g., Not available at this time, Please book for a later slot..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-transparent"
                  rows={3}
                />
                <p className="text-xs text-gray-500 mt-1">
                  The student will be notified that you're not available and can
                  book later
                </p>
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={rejectBooking}
                disabled={actionLoading === "reject"}
                className="flex-1 bg-red-600 text-white py-2 px-4 rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {actionLoading === "reject" ? (
                  <>
                    <FaSpinner className="animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <FaTimesCircle />
                    Reject Booking
                  </>
                )}
              </button>
              <button
                onClick={() => {
                  setShowRejectModal(false);
                  setSelectedBooking(null);
                  setRejectReason("");
                }}
                disabled={actionLoading === "reject"}
                className="flex-1 bg-gray-200 text-gray-700 py-2 px-4 rounded-lg hover:bg-gray-300 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Complete Session Modal */}
      {showCompleteModal && selectedBooking && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-xl">
            <h3 className="text-xl font-bold text-gray-900 mb-4">
              Complete Session
            </h3>
            <div className="space-y-4">
              <div className="bg-green-50 p-4 rounded-lg border border-green-200">
                <p className="text-sm text-green-800">
                  <strong>Student:</strong>{" "}
                  {selectedBooking.studentId?.fullName || "Student"}
                  <br />
                  <strong>Subject:</strong> {selectedBooking.subject}
                  <br />
                  <strong>Session Time:</strong>{" "}
                  {formatDate(selectedBooking.startTime).date} at{" "}
                  {formatDate(selectedBooking.startTime).time}
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Session Notes (Optional)
                </label>
                <textarea
                  value={sessionNotes}
                  onChange={(e) => setSessionNotes(e.target.value)}
                  placeholder="Brief summary of what was covered in the session..."
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  rows={4}
                />
                <p className="text-xs text-gray-500 mt-1">
                  Add any important points covered or topics discussed
                </p>
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={completeSession}
                disabled={actionLoading === "complete"}
                className="flex-1 bg-blue-600 text-white py-2 px-4 rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {actionLoading === "complete" ? (
                  <>
                    <FaSpinner className="animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <FaCheck />
                    Complete Session
                  </>
                )}
              </button>
              <button
                onClick={() => {
                  setShowCompleteModal(false);
                  setSelectedBooking(null);
                  setSessionNotes("");
                }}
                disabled={actionLoading === "complete"}
                className="flex-1 bg-gray-200 text-gray-700 py-2 px-4 rounded-lg hover:bg-gray-300 transition-colors disabled:opacity-50"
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

export default TeacherBookingManagement;
