export const lessonStatusColors: Record<string, string> = {
  held: "bg-yellow-100 text-yellow-800",
  confirmed: "bg-green-700 text-white",
  in_progress: "bg-purple-700 text-white",
  completed: "bg-green-100 text-green-800",
  canceled: "bg-red-100 text-red-800",
  late_cancel: "bg-red-100 text-red-800",
  no_show: "bg-gray-100 text-gray-800",
};

/** Returns display status key — "in_progress" when the lesson is happening now */
export function getLessonDisplayStatus(
  status: string,
  startsAt: string | Date,
  endsAt: string | Date,
): string {
  if (status === "confirmed") {
    const now = new Date();
    if (now >= new Date(startsAt) && now <= new Date(endsAt)) return "in_progress";
  }
  return status;
}

const lessonStatusLabels: Record<string, string> = {
  held: "Held",
  confirmed: "Booking confirmed",
  in_progress: "Lesson in progress",
  completed: "Lesson completed",
  canceled: "Cancelled",
  late_cancel: "Late cancellation",
  no_show: "No show",
};

/** Returns human-readable label for a lesson display status */
export function getLessonStatusLabel(displayStatus: string): string {
  return lessonStatusLabels[displayStatus] ?? displayStatus.replace(/_/g, " ");
}

export const paymentStatusColors: Record<string, string> = {
  succeeded: "bg-green-100 text-green-800",
  pending: "bg-yellow-100 text-yellow-800",
  failed: "bg-red-100 text-red-800",
  refunded: "bg-blue-100 text-blue-800",
  partially_refunded: "bg-orange-100 text-orange-800",
};

export const paymentStatusLabels: Record<string, string> = {
  succeeded: "Lesson completed",
  pending: "Pending",
  failed: "Failed",
  refunded: "Canceled",
  partially_refunded: "Partial refunded",
};

export const goalStatusColors: Record<string, string> = {
  not_started: "bg-gray-100 text-gray-800",
  in_progress: "bg-yellow-100 text-yellow-800",
  met: "bg-green-100 text-green-800",
};

export const roleColors: Record<string, string> = {
  superadmin: "bg-red-100 text-red-800",
  tutor: "bg-blue-100 text-blue-800",
  client: "bg-green-100 text-green-800",
};

export const userStatusColors: Record<string, string> = {
  active: "bg-green-100 text-green-800",
  pending: "bg-yellow-100 text-yellow-800",
  inactive: "bg-gray-100 text-gray-800",
  suspended: "bg-red-100 text-red-800",
};
