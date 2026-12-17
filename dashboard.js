let allAssignments = [];

const totalCount = document.getElementById("totalCount");
const pendingCount = document.getElementById("pendingCount");
const dueSoonCount = document.getElementById("dueSoonCount");
const missedCount = document.getElementById("missedCount");

const searchInput = document.getElementById("searchInput");
const courseFilter = document.getElementById("courseFilter");
const statusFilter = document.getElementById("statusFilter");
const assignmentTable = document.getElementById("assignmentTable");

const refreshBtn = document.getElementById("refreshBtn");
const exportBtn = document.getElementById("exportBtn");
const clearBtn = document.getElementById("clearBtn");

document.addEventListener("DOMContentLoaded", loadAssignments);

searchInput.addEventListener("input", renderTable);
courseFilter.addEventListener("change", renderTable);
statusFilter.addEventListener("change", renderTable);

refreshBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "SCAN_CURRENT_TAB" }, (response) => {
    if (!response || !response.success) {
      alert(response?.error || "Open LMS assignment page first, then refresh.");
      return;
    }

    loadAssignments();
  });
});

exportBtn.addEventListener("click", exportCSV);

clearBtn.addEventListener("click", () => {
  const confirmed = confirm("Clear all saved assignments?");

  if (!confirmed) return;

  chrome.runtime.sendMessage({ type: "CLEAR_ASSIGNMENTS" }, () => {
    allAssignments = [];
    renderStats();
    renderCourseFilter();
    renderTable();
  });
});

function loadAssignments() {
  chrome.runtime.sendMessage({ type: "GET_ASSIGNMENTS" }, (response) => {
    if (!response || !response.success) {
      allAssignments = [];
    } else {
      allAssignments = normalizeAssignments(response.assignments || []);
    }

    renderStats();
    renderCourseFilter();
    renderTable();
  });
}

function normalizeAssignments(assignments) {
  const now = new Date();

  return assignments
    .map((item) => {
      const deadlineDate = new Date(item.deadlineISO || item.deadline);
      const diffMs = deadlineDate - now;
      const diffHours = diffMs / (1000 * 60 * 60);
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      const isInvalidDate = isNaN(deadlineDate.getTime());

      const isMissed = !item.isSubmitted && !isInvalidDate && diffMs < 0;

      let statusKey = "pending";

      if (item.isSubmitted) statusKey = "submitted";
      else if (isMissed) statusKey = "missed";
      else if (diffHours >= 0 && diffHours <= 48) statusKey = "dueSoon";

      return {
        ...item,
        deadlineDate,
        diffMs,
        diffHours,
        diffDays,
        isInvalidDate,
        isMissed,
        statusKey
      };
    })
    .sort((a, b) => {
      if (a.isSubmitted !== b.isSubmitted) return a.isSubmitted ? 1 : -1;
      if (a.isMissed !== b.isMissed) return a.isMissed ? 1 : -1;
      return a.deadlineDate - b.deadlineDate;
    });
}

function renderStats() {
  const pending = allAssignments.filter(
    (item) => !item.isSubmitted && !item.isMissed
  );

  const dueSoon = allAssignments.filter(
    (item) => item.statusKey === "dueSoon"
  );

  const missed = allAssignments.filter(
    (item) => item.statusKey === "missed"
  );

  totalCount.textContent = allAssignments.length;
  pendingCount.textContent = pending.length;
  dueSoonCount.textContent = dueSoon.length;
  missedCount.textContent = missed.length;
}

function renderCourseFilter() {
  const selectedValue = courseFilter.value;

  const courses = [...new Set(allAssignments.map((item) => item.course))]
    .filter(Boolean)
    .sort();

  courseFilter.innerHTML = `<option value="">All Courses</option>`;

  courses.forEach((course) => {
    const option = document.createElement("option");
    option.value = course;
    option.textContent = course;
    courseFilter.appendChild(option);
  });

  courseFilter.value = selectedValue;
}

function renderTable() {
  const search = searchInput.value.toLowerCase().trim();
  const selectedCourse = courseFilter.value;
  const selectedStatus = statusFilter.value;

  const filtered = allAssignments.filter((item) => {
    const matchesSearch =
      !search ||
      item.title?.toLowerCase().includes(search) ||
      item.course?.toLowerCase().includes(search);

    const matchesCourse =
      !selectedCourse || item.course === selectedCourse;

    const matchesStatus =
      !selectedStatus || item.statusKey === selectedStatus;

    return matchesSearch && matchesCourse && matchesStatus;
  });

  if (!filtered.length) {
    assignmentTable.innerHTML = `
      <tr>
        <td colspan="7" class="empty">No assignments found.</td>
      </tr>
    `;
    return;
  }

  assignmentTable.innerHTML = filtered
    .map((item) => {
      const deadline = item.isInvalidDate
        ? item.deadline
        : formatDate(item.deadlineDate);

      const statusLabel = getStatusLabel(item);

      return `
        <tr>
          <td>${escapeHTML(item.course || "Unknown Course")}</td>
          <td><strong>${escapeHTML(item.title || "")}</strong></td>
          <td>${escapeHTML(deadline)}</td>
          <td><span class="status ${item.statusKey}">${escapeHTML(statusLabel)}</span></td>
          <td>${escapeHTML(item.submissionStatus || "-")}</td>
          <td>${escapeHTML(item.marks || "-")}</td>
          <td><a href="${escapeAttribute(item.submitLink || item.sourceUrl || "#")}" target="_blank">Open</a></td>
        </tr>
      `;
    })
    .join("");
}

function getStatusLabel(item) {
  if (item.statusKey === "submitted") return "Submitted";
  if (item.statusKey === "missed") return "Missed";
  if (item.statusKey === "dueSoon") return "Due Soon";

  if (item.diffDays <= 0) return "Due Today";
  if (item.diffDays === 1) return "1 Day Left";

  return `${item.diffDays} Days Left`;
}

function exportCSV() {
  if (!allAssignments.length) {
    alert("No assignments to export.");
    return;
  }

  const headers = [
    "Course",
    "Assignment",
    "Deadline",
    "Status",
    "Submission",
    "Marks",
    "Source URL"
  ];

  const rows = allAssignments.map((item) => [
    item.course,
    item.title,
    item.deadlineISO || item.deadline,
    getStatusLabel(item),
    item.submissionStatus,
    item.marks,
    item.sourceUrl
  ]);

  const csv = [
    headers,
    ...rows
  ]
    .map((row) =>
      row.map((cell) => `"${String(cell || "").replaceAll('"', '""')}"`).join(",")
    )
    .join("\n");

  const blob = new Blob([csv], {
    type: "text/csv"
  });

  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = "bu-assignment-deadlines.csv";
  a.click();

  URL.revokeObjectURL(url);
}

function formatDate(date) {
  return date.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function escapeHTML(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHTML(value);
}