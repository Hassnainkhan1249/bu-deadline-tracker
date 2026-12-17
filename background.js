const STORAGE_KEYS = {
  ASSIGNMENTS: "bu_assignments",
  LAST_SYNC: "bu_last_sync"
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("deadline_check", {
    periodInMinutes: 60
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "GET_ASSIGNMENTS") {
    getAssignments()
      .then((data) => sendResponse({ success: true, ...data }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.type === "SCAN_CURRENT_TAB") {
    scanCurrentTab()
      .then((result) => sendResponse(result))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (message.type === "CLEAR_ASSIGNMENTS") {
    clearAssignments()
      .then(() => sendResponse({ success: true }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  }
});

async function getAssignments() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.ASSIGNMENTS,
    STORAGE_KEYS.LAST_SYNC
  ]);

  return {
    assignments: data[STORAGE_KEYS.ASSIGNMENTS] || [],
    lastSync: data[STORAGE_KEYS.LAST_SYNC] || null
  };
}

async function saveAssignments(newAssignments) {
  const currentData = await getAssignments();
  const existingAssignments = currentData.assignments || [];

  const map = new Map();

  existingAssignments.forEach((item) => {
    if (item.id) map.set(item.id, item);
  });

  newAssignments.forEach((item) => {
    if (item.id) map.set(item.id, item);
  });

  const mergedAssignments = Array.from(map.values()).sort((a, b) => {
    const dateA = new Date(a.deadlineISO || a.deadline);
    const dateB = new Date(b.deadlineISO || b.deadline);

    if (isNaN(dateA.getTime())) return 1;
    if (isNaN(dateB.getTime())) return -1;

    return dateA - dateB;
  });

  const lastSync = new Date().toISOString();

  await chrome.storage.local.set({
    [STORAGE_KEYS.ASSIGNMENTS]: mergedAssignments,
    [STORAGE_KEYS.LAST_SYNC]: lastSync
  });

  return {
    count: mergedAssignments.length,
    lastSync
  };
}

async function clearAssignments() {
  await chrome.storage.local.remove([
    STORAGE_KEYS.ASSIGNMENTS,
    STORAGE_KEYS.LAST_SYNC
  ]);
}

async function scanCurrentTab() {
  const tabs = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });

  if (!tabs || !tabs.length) {
    return {
      success: false,
      error: "No active tab found."
    };
  }

  const tab = tabs[0];

  if (!tab.url || !tab.url.includes("lms.bahria.edu.pk")) {
    return {
      success: false,
      error: "Please open Bahria LMS first."
    };
  }

  if (!tab.url.includes("/Student/Assignments.php")) {
    return {
      success: false,
      error: "Please open LMS Assignments page first: https://lms.bahria.edu.pk/Student/Assignments.php"
    };
  }

  const injectionResults = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: scanAssignmentsOnLmsPage
  });

  const scanResult = injectionResults?.[0]?.result || {};
  const assignments = scanResult.assignments || [];

  if (!assignments.length) {
    return {
      success: false,
      error: `No assignments found. Debug: ${scanResult.debug || "No debug info"}`
    };
  }

  const saveResult = await saveAssignments(assignments);

  return {
    success: true,
    count: assignments.length,
    assignments,
    saved: saveResult
  };
}

async function scanAssignmentsOnLmsPage() {
  const WAIT_MS = 1800;

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function triggerChange(element) {
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));

    if (window.jQuery) {
      window.jQuery(element).trigger("change");
    }
  }

  function getSelects() {
    return Array.from(document.querySelectorAll("select"));
  }

  function isSemesterSelect(select) {
    const optionText = Array.from(select.options)
      .map((option) => cleanText(option.innerText).toLowerCase())
      .join(" ");

    return (
      optionText.includes("spring") ||
      optionText.includes("fall") ||
      optionText.includes("summer")
    );
  }

  function findCourseSelect() {
    const selects = getSelects();

    const nonSemester = selects.filter((select) => !isSemesterSelect(select));

    if (nonSemester.length > 0) return nonSemester[0];

    if (selects.length >= 2) return selects[1];

    return null;
  }

  function getSemesterName() {
    const semesterSelect = getSelects().find(isSemesterSelect);

    if (semesterSelect && semesterSelect.selectedOptions.length > 0) {
      return cleanText(semesterSelect.selectedOptions[0].innerText);
    }

    return "";
  }

  function getCurrentCourseName() {
    const courseSelect = findCourseSelect();

    if (courseSelect && courseSelect.selectedOptions.length > 0) {
      return cleanText(courseSelect.selectedOptions[0].innerText);
    }

    return "Unknown Course";
  }

  function findAssignmentTable() {
    const tables = Array.from(document.querySelectorAll("table"));

    if (!tables.length) return null;

    const assignmentTable = tables.find((table) => {
      const text = cleanText(table.innerText).toLowerCase();

      return (
        text.includes("assign") ||
        text.includes("deadline") ||
        text.includes("submission") ||
        text.includes("marks")
      );
    });

    return assignmentTable || tables[0];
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

  function getSubmitLink(actionCell) {
    if (!actionCell) return window.location.href;

    const link = actionCell.querySelector("a");

    if (link && link.href) return link.href;

    return window.location.href;
  }

  function extractDeadlineFromText(text) {
    const cleaned = cleanText(text);

    const match = cleaned.match(
      /\d{1,2}\s+[A-Za-z]+\s+\d{4}\s*[-–]\s*\d{1,2}:\d{2}\s*(AM|PM|am|pm)/
    );

    return match ? match[0] : cleaned;
  }

  function scanVisibleCourse(courseName) {
    const table = findAssignmentTable();

    if (!table) return [];

    const semester = getSemesterName();

    const rows = Array.from(table.querySelectorAll("tr"));
    const assignments = [];

    rows.forEach((row, index) => {
      const cells = Array.from(row.querySelectorAll("td"));

      if (cells.length < 4) return;

      const rowText = cleanText(row.innerText);
      const rowTextLower = rowText.toLowerCase();

      if (
        rowTextLower.includes("please select a course") ||
        rowTextLower.includes("assign. no") ||
        rowTextLower.includes("no record") ||
        rowTextLower.includes("no assignment")
      ) {
        return;
      }

      const hasDate = /\d{1,2}\s+[A-Za-z]+\s+\d{4}/.test(rowText);

      if (!hasDate) return;

      const assignmentNo = cleanText(cells[0]?.innerText || String(index));
      const title = cleanText(cells[1]?.innerText || "");

      const assignmentRemarks = cleanText(cells[2]?.innerText || "");
      const submissionStatus = cleanText(cells[3]?.innerText || "");
      const marksObtained = cleanText(cells[4]?.innerText || "");
      const returnedSubmission = cleanText(cells[5]?.innerText || "");
      const actionText = cleanText(cells[cells.length - 2]?.innerText || "");
      const rawDeadlineText = cleanText(cells[cells.length - 1]?.innerText || "");

      const deadlineText = extractDeadlineFromText(rawDeadlineText);

      if (!title || !deadlineText) return;

      const deadlineISO = parseDeadline(deadlineText);

      const isSubmitted =
        submissionStatus.toLowerCase().includes("submission") &&
        !submissionStatus.toLowerCase().includes("no submission");

      const isExpired =
        actionText.toLowerCase().includes("deadline exceeded") ||
        rowTextLower.includes("deadline exceeded");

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
        submitLink: getSubmitLink(cells[cells.length - 2]),
        scannedAt: new Date().toISOString()
      });
    });

    return assignments;
  }

  const courseSelect = findCourseSelect();
  const allAssignments = [];

  const visibleCourseName = getCurrentCourseName();
  const visibleAssignments = scanVisibleCourse(visibleCourseName);
  allAssignments.push(...visibleAssignments);

  if (!courseSelect) {
    return {
      assignments: allAssignments,
      debug: `No course dropdown found. Visible assignments: ${visibleAssignments.length}`
    };
  }

  const originalValue = courseSelect.value;

  const options = Array.from(courseSelect.options).filter((option) => {
    const text = cleanText(option.innerText);
    const value = cleanText(option.value);

    if (!text) return false;
    if (text.toLowerCase().includes("select course")) return false;
    if (value === "" || value === "0") return false;

    return true;
  });

  for (const option of options) {
    const courseName = cleanText(option.innerText);

    courseSelect.value = option.value;
    triggerChange(courseSelect);

    await wait(WAIT_MS);

    const scanned = scanVisibleCourse(courseName);
    allAssignments.push(...scanned);
  }

  courseSelect.value = originalValue;
  triggerChange(courseSelect);

  const uniqueMap = new Map();

  allAssignments.forEach((item) => {
    if (item.id) uniqueMap.set(item.id, item);
  });

  return {
    assignments: Array.from(uniqueMap.values()),
    debug: `Courses: ${options.length}, Total assignments: ${uniqueMap.size}, Visible first: ${visibleAssignments.length}`
  };
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "deadline_check") return;

  const data = await getAssignments();
  const assignments = data.assignments || [];

  const now = new Date();
  const next24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const dueSoon = assignments.filter((item) => {
    if (item.isSubmitted) return false;

    const deadline = new Date(item.deadlineISO || item.deadline);
    return deadline > now && deadline <= next24Hours;
  });

  if (dueSoon.length > 0) {
    chrome.notifications.create({
      type: "basic",
      title: "BU Deadline Tracker",
      message: `${dueSoon.length} assignment(s) due within 24 hours.`
    });
  }
});