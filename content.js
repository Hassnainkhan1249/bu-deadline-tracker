(function () {
  console.log("BU Deadline Tracker: content script active");

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "SCAN_ASSIGNMENTS") {
      try {
        const assignments = scanAssignmentPage();

        chrome.runtime.sendMessage(
          {
            type: "SAVE_ASSIGNMENTS",
            assignments
          },
          (saveResponse) => {
            sendResponse({
              success: true,
              count: assignments.length,
              assignments,
              saved: saveResponse
            });
          }
        );
      } catch (error) {
        sendResponse({
          success: false,
          error: error.message
        });
      }

      return true;
    }
  });

  function scanAssignmentPage() {
    const table = findAssignmentTable();

    if (!table) {
      throw new Error("Assignment table not found. Please open the LMS Assignments page.");
    }

    const courseName = getSelectedCourseName();
    const semester = getSelectedSemesterName();

    const rows = Array.from(table.querySelectorAll("tbody tr"));
    const assignments = [];

    rows.forEach((row, index) => {
      const cells = Array.from(row.querySelectorAll("td"));

      if (cells.length < 8) return;

      const assignmentNo = cleanText(cells[0]?.innerText);
      const title = cleanText(cells[1]?.innerText);
      const assignmentRemarks = cleanText(cells[2]?.innerText);
      const submissionStatus = cleanText(cells[3]?.innerText);
      const marksObtained = cleanText(cells[4]?.innerText);
      const returnedSubmission = cleanText(cells[5]?.innerText);
      const actionText = cleanText(cells[6]?.innerText);
      const deadlineText = cleanText(cells[7]?.innerText);

      if (!title || !deadlineText) return;

      const deadlineISO = parseDeadline(deadlineText);
      const submitLink = getSubmitLink(cells[6]) || window.location.href;

      const isSubmitted =
        submissionStatus.toLowerCase().includes("submission") &&
        !submissionStatus.toLowerCase().includes("no submission");

      const isExpired =
        actionText.toLowerCase().includes("deadline exceeded") ||
        deadlineText.toLowerCase().includes("deadline exceeded");

      assignments.push({
        id: createId(courseName, assignmentNo, title, deadlineText),
        assignmentNo,
        title,
        course: courseName,
        semester,
        assignmentRemarks,
        submissionStatus,
        marks: marksObtained,
        returnedSubmission,
        actionText,
        deadline: deadlineText,
        deadlineISO,
        isSubmitted,
        isExpired,
        sourceUrl: window.location.href,
        submitLink,
        scannedAt: new Date().toISOString()
      });
    });

    console.log("BU Deadline Tracker scanned:", assignments);

    return assignments;
  }

  function findAssignmentTable() {
    const tables = Array.from(document.querySelectorAll("table"));

    return tables.find((table) => {
      const text = table.innerText.toLowerCase();

      return (
        text.includes("assign") &&
        text.includes("deadline") &&
        text.includes("submission")
      );
    });
  }

  function getSelectedCourseName() {
    const selects = Array.from(document.querySelectorAll("select"));

    const courseSelect = selects.find((select) => {
      const parentText = cleanText(select.parentElement?.innerText || "").toLowerCase();
      const selectedText = cleanText(select.selectedOptions?.[0]?.innerText || "");

      return (
        parentText.includes("course") ||
        selectedText.length > 0
      );
    });

    if (courseSelect && courseSelect.selectedOptions.length > 0) {
      return cleanText(courseSelect.selectedOptions[0].innerText);
    }

    return "Unknown Course";
  }

  function getSelectedSemesterName() {
    const selects = Array.from(document.querySelectorAll("select"));

    const semesterSelect = selects.find((select) => {
      const selectedText = cleanText(select.selectedOptions?.[0]?.innerText || "").toLowerCase();

      return (
        selectedText.includes("spring") ||
        selectedText.includes("fall") ||
        selectedText.includes("summer")
      );
    });

    if (semesterSelect && semesterSelect.selectedOptions.length > 0) {
      return cleanText(semesterSelect.selectedOptions[0].innerText);
    }

    return "";
  }

  function getSubmitLink(actionCell) {
    if (!actionCell) return null;

    const link = actionCell.querySelector("a");

    if (link && link.href) {
      return link.href;
    }

    return window.location.href;
  }

  function parseDeadline(text) {
    const cleaned = cleanText(text);

    const match = cleaned.match(
      /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s*[-–]\s*(\d{1,2}):(\d{2})\s*(AM|PM|am|pm)/
    );

    if (!match) {
      const fallback = new Date(cleaned);
      return isNaN(fallback.getTime()) ? "" : fallback.toISOString();
    }

    const day = Number(match[1]);
    const monthName = match[2].toLowerCase();
    const year = Number(match[3]);
    let hour = Number(match[4]);
    const minute = Number(match[5]);
    const ampm = match[6].toUpperCase();

    const months = {
      january: 0,
      february: 1,
      march: 2,
      april: 3,
      may: 4,
      june: 5,
      july: 6,
      august: 7,
      september: 8,
      october: 9,
      november: 10,
      december: 11,
      jan: 0,
      feb: 1,
      mar: 2,
      apr: 3,
      jun: 5,
      jul: 6,
      aug: 7,
      sep: 8,
      sept: 8,
      oct: 9,
      nov: 10,
      dec: 11
    };

    if (ampm === "PM" && hour !== 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;

    const month = months[monthName];

    if (month === undefined) return "";

    const date = new Date(year, month, day, hour, minute);
    return date.toISOString();
  }

  function createId(course, assignmentNo, title, deadline) {
    return `${course}|${assignmentNo}|${title}|${deadline}`
      .toLowerCase()
      .replace(/\s+/g, "_")
      .replace(/[^\w|:-]/g, "");
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
})();