import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import { getFirestore, collection, addDoc, getDocs, doc, updateDoc, setDoc, getDoc, query, where, deleteDoc } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";
import { getAuth, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyBtrPLHITnccPvM4QcG6QLw1ZwBSZ-aPh4",
  authDomain: "attendance-system-a5e4c.firebaseapp.com",
  projectId: "attendance-system-a5e4c"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

let currentUser = null;
let studentData = null;
let autoCloseTimer = null;

// FIXED: Get today's date in YYYY-MM-DD format based on LOCAL time
function getTodayDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDate(dateStr) {
  const date = new Date(dateStr + 'T00:00:00');
  return date.toLocaleDateString('en-US', { 
    year: 'numeric', 
    month: 'long', 
    day: 'numeric' 
  });
}

// ==================== AUTH CHECK ====================
onAuthStateChanged(auth, async (user) => {
  const role = localStorage.getItem("role");
  
  if (role === "admin") {
    currentUser = { email: "admin@school.com", uid: "admin" };
    await initAdmin();
    return;
  }
  
  if (!user) {
    window.location.href = "login.html";
  } else {
    currentUser = user;
    await initStudent(user);
  }
});

// ==================== STUDENT INIT ====================
async function initStudent(user) {
  document.getElementById("userRole").innerText = "Student";
  document.getElementById("adminNav").classList.add("hidden");
  
  const studentDoc = await getDoc(doc(db, "students", user.uid));
  if (studentDoc.exists()) {
    studentData = studentDoc.data();
    document.getElementById("studentInfo").innerText = 
      `🎓 ${studentData.name}\n📋 ${studentData.roll}`;
  }
  
  document.getElementById("attendanceSection").classList.remove("hidden");
  document.getElementById("assignmentSection").classList.remove("hidden");
  document.getElementById("allStudentsSection").classList.add("hidden");
  document.getElementById("allAttendanceSection").classList.add("hidden");
  document.getElementById("createAssignmentSection").classList.add("hidden");
  document.getElementById("manageStudentsSection").classList.add("hidden");
  
  await checkAttendanceStatus();
  await loadStudentAttendanceWithAbsentDays();
  await calculateAttendanceStats();
  await loadStudentAssignments();
}

// ==================== ADMIN INIT ====================
async function initAdmin() {
  document.getElementById("userRole").innerText = "Administrator";
  document.getElementById("adminNav").classList.remove("hidden");
  document.getElementById("studentInfo").innerText = "";
  
  document.getElementById("attendanceSection").classList.add("hidden");
  document.getElementById("assignmentSection").classList.add("hidden");
  document.getElementById("attendanceBanner").classList.add("hidden");
  
  // FIXED: Force set date picker to today's date
  const datePicker = document.getElementById("adminDateSelect");
  if (datePicker) {
    datePicker.value = getTodayDate();
  }
  
  await loadAttendanceStatus();
  showSection('students');
}

// ==================== SECTION SWITCHING ====================
window.showSection = (section) => {
  const sections = [
    'allStudentsSection', 
    'allAttendanceSection', 
    'createAssignmentSection', 
    'manageStudentsSection'
  ];
  sections.forEach(s => {
    const el = document.getElementById(s);
    if (el) el.classList.add("hidden");
  });
  
  const sectionMap = {
    'students': 'allStudentsSection',
    'allAttendance': 'allAttendanceSection',
    'createAssignment': 'createAssignmentSection',
    'manageStudents': 'manageStudentsSection'
  };
  
  const targetSection = sectionMap[section];
  if (targetSection) {
    const el = document.getElementById(targetSection);
    if (el) el.classList.remove("hidden");
    
    if (section === 'students') loadAllStudents();
    else if (section === 'allAttendance') loadAllAttendance();
    else if (section === 'createAssignment') loadAdminAssignments();
    else if (section === 'manageStudents') filterStudents();
  }
};

// ==================== ATTENDANCE TOGGLE ====================
window.toggleAttendance = async () => {
  const statusDoc = await getDoc(doc(db, "settings", "attendance"));
  const currentStatus = statusDoc.exists() ? statusDoc.data().enabled : false;
  
  const adminDateInput = document.getElementById("adminDateSelect");
  const selectedDate = adminDateInput ? adminDateInput.value : getTodayDate();
  const timerMinutes = parseInt(document.getElementById("timerMinutes")?.value || 0);
  
  if (!currentStatus) {
    // OPEN ATTENDANCE
    await setDoc(doc(db, "settings", "attendance"), {
      enabled: true,
      currentDate: selectedDate || getTodayDate(),
      openedAt: new Date().toISOString(),
      autoCloseMinutes: timerMinutes,
      autoClosed: false
    });
    
    await setDoc(doc(db, "attendance_days", selectedDate || getTodayDate()), {
      date: selectedDate || getTodayDate(),
      formattedDate: formatDate(selectedDate || getTodayDate())
    });
    
    if (timerMinutes > 0) {
      startAutoCloseTimer(timerMinutes, selectedDate || getTodayDate());
    }
    
  } else {
    // CLOSE ATTENDANCE
    await setDoc(doc(db, "settings", "attendance"), {
      enabled: false,
      currentDate: null,
      autoCloseMinutes: 0
    }, { merge: true });
    
    if (autoCloseTimer) {
      clearInterval(autoCloseTimer);
      autoCloseTimer = null;
    }
    
    updateTimerDisplay(0, 0);
  }
  
  await loadAttendanceStatus();
};

function startAutoCloseTimer(totalMinutes, date) {
  if (autoCloseTimer) clearInterval(autoCloseTimer);
  
  let secondsLeft = totalMinutes * 60;
  updateTimerDisplay(Math.floor(secondsLeft / 60), secondsLeft % 60);
  
  autoCloseTimer = setInterval(async () => {
    secondsLeft--;
    
    if (secondsLeft <= 0) {
      clearInterval(autoCloseTimer);
      autoCloseTimer = null;
      
      await setDoc(doc(db, "settings", "attendance"), {
        enabled: false,
        currentDate: null,
        autoClosed: true,
        autoCloseMinutes: 0
      }, { merge: true });
      
      updateTimerDisplay(0, 0);
      await loadAttendanceStatus();
      
    } else {
      const mins = Math.floor(secondsLeft / 60);
      const secs = secondsLeft % 60;
      updateTimerDisplay(mins, secs);
    }
  }, 1000);
}

function updateTimerDisplay(minutes, seconds) {
  const timerDisplay = document.getElementById("timerDisplay");
  if (timerDisplay) {
    if (minutes > 0 || seconds > 0) {
      timerDisplay.innerHTML = `⏱️ Auto-close in: <span class="font-bold">${minutes}:${seconds.toString().padStart(2, '0')}</span>`;
      timerDisplay.classList.remove("hidden");
    } else {
      timerDisplay.classList.add("hidden");
    }
  }
}

// FIXED: Proper button states for attendance open/closed
async function loadAttendanceStatus() {
  const statusDoc = await getDoc(doc(db, "settings", "attendance"));
  const isEnabled = statusDoc.exists() ? statusDoc.data().enabled : false;
  const currentDate = statusDoc.exists() ? statusDoc.data().currentDate : null;
  
  const role = localStorage.getItem("role");
  
  if (role === "admin") {
    // Always set date picker to today
    const datePicker = document.getElementById("adminDateSelect");
    if (datePicker) {
      datePicker.value = getTodayDate();
    }
    
    document.getElementById("attendanceStatus").innerText = isEnabled ? "✅ OPEN" : "❌ CLOSED";
    document.getElementById("toggleAttendanceBtn").innerText = isEnabled ? "Close Attendance" : "Open Attendance";
    
    if (isEnabled && currentDate) {
      document.getElementById("attendanceStatus").innerText += ` (${formatDate(currentDate)})`;
    }
    
    if (!isEnabled && autoCloseTimer) {
      clearInterval(autoCloseTimer);
      autoCloseTimer = null;
      updateTimerDisplay(0, 0);
    }
  } else {
    // STUDENT SIDE - Proper button styling
    const banner = document.getElementById("attendanceBanner");
    const btn = document.getElementById("markAttendanceBtn");
    
    banner.classList.remove("hidden");
    
    if (isEnabled) {
      banner.className = "p-4 rounded mb-4 text-center font-bold bg-green-100 text-green-700 border border-green-300";
      banner.innerHTML = `✅ Attendance is <span class="underline">OPEN</span> for ${formatDate(currentDate || getTodayDate())}<br>
        <span class="text-sm font-normal">Click the button below to mark your attendance</span>`;
      
      btn.disabled = false;
      btn.className = "bg-indigo-500 text-white p-4 rounded-lg text-lg w-full mb-6 hover:bg-indigo-600 transition-all transform hover:scale-105 cursor-pointer shadow-lg";
      btn.innerHTML = "📝 Mark Today's Attendance";
      
    } else {
      banner.className = "p-4 rounded mb-4 text-center font-bold bg-gray-100 text-gray-500 border border-gray-300";
      banner.innerHTML = `🔒 Attendance is currently <span class="font-extrabold">CLOSED</span><br>
        <span class="text-sm font-normal">Wait for admin to open attendance</span>`;
      
      btn.disabled = true;
      btn.className = "bg-gray-300 text-gray-500 p-4 rounded-lg text-lg w-full mb-6 cursor-not-allowed opacity-60";
      btn.innerHTML = "🔒 Attendance Closed";
    }
  }
}

// ==================== STUDENT: MARK ATTENDANCE ====================
window.markAttendance = async () => {
  if (!studentData) {
    alert("Student data not loaded. Please refresh.");
    return;
  }
  
  const statusDoc = await getDoc(doc(db, "settings", "attendance"));
  if (!statusDoc.exists() || !statusDoc.data().enabled) {
    return;
  }
  
  const attendanceDate = statusDoc.data().currentDate || getTodayDate();
  
  const q = query(
    collection(db, "attendance"),
    where("email", "==", currentUser.email),
    where("dateStr", "==", attendanceDate)
  );
  
  const snapshot = await getDocs(q);
  if (!snapshot.empty) {
    alert(`You already marked attendance for ${formatDate(attendanceDate)}!`);
    return;
  }
  
  const btn = document.getElementById("markAttendanceBtn");
  btn.innerHTML = "⏳ Marking...";
  btn.disabled = true;
  
  try {
    await addDoc(collection(db, "attendance"), {
      name: studentData.name,
      roll: studentData.roll,
      email: currentUser.email,
      date: formatDate(attendanceDate),
      dateStr: attendanceDate,
      timestamp: new Date().toISOString()
    });
    
    btn.innerHTML = "✅ Attendance Marked!";
    btn.className = "bg-green-500 text-white p-4 rounded-lg text-lg w-full mb-6 cursor-not-allowed";
    btn.disabled = true;
    
    await loadStudentAttendanceWithAbsentDays();
    await calculateAttendanceStats();
    await checkAttendanceStatus();
    
  } catch (error) {
    btn.innerHTML = "📝 Mark Today's Attendance";
    btn.className = "bg-indigo-500 text-white p-4 rounded-lg text-lg w-full mb-6 hover:bg-indigo-600 transition-all transform hover:scale-105 cursor-pointer shadow-lg";
    btn.disabled = false;
    alert("Error marking attendance. Try again.");
  }
};

async function checkAttendanceStatus() {
  const statusDoc = await getDoc(doc(db, "settings", "attendance"));
  const isEnabled = statusDoc.exists() ? statusDoc.data().enabled : false;
  const attendanceDate = statusDoc.exists() ? statusDoc.data().currentDate : getTodayDate();
  
  const q = query(
    collection(db, "attendance"),
    where("email", "==", currentUser.email),
    where("dateStr", "==", attendanceDate)
  );
  
  const snapshot = await getDocs(q);
  const todayStatus = document.getElementById("todayStatus");
  const btn = document.getElementById("markAttendanceBtn");
  
  if (!snapshot.empty) {
    todayStatus.innerText = `✅ You've already marked attendance for ${formatDate(attendanceDate)}`;
    todayStatus.className = "mt-4 text-center font-bold text-green-600 bg-green-50 p-3 rounded-lg";
    
    btn.innerHTML = "✅ Already Marked for Today";
    btn.className = "bg-green-500 text-white p-4 rounded-lg text-lg w-full mb-6 cursor-not-allowed opacity-75";
    btn.disabled = true;
  } else {
    todayStatus.innerText = "";
    todayStatus.className = "";
    
    if (isEnabled) {
      btn.innerHTML = "📝 Mark Today's Attendance";
      btn.className = "bg-indigo-500 text-white p-4 rounded-lg text-lg w-full mb-6 hover:bg-indigo-600 transition-all transform hover:scale-105 cursor-pointer shadow-lg";
      btn.disabled = false;
    }
  }
}

async function loadStudentAttendanceWithAbsentDays() {
  const table = document.getElementById("tableBody");
  table.innerHTML = "";
  
  const daysSnap = await getDocs(collection(db, "attendance_days"));
  const allDays = [];
  daysSnap.forEach(doc => {
    allDays.push({
      dateStr: doc.data().date,
      formattedDate: doc.data().formattedDate || formatDate(doc.data().date)
    });
  });
  
  allDays.sort((a, b) => b.dateStr.localeCompare(a.dateStr));
  
  const attSnap = await getDocs(query(
    collection(db, "attendance"),
    where("email", "==", currentUser.email)
  ));
  
  const markedDates = new Set();
  attSnap.forEach(doc => {
    markedDates.add(doc.data().dateStr);
  });
  
  allDays.forEach(day => {
    const isPresent = markedDates.has(day.dateStr);
    table.innerHTML += `
      <tr class="border-b hover:bg-gray-50">
        <td class="p-3">${day.formattedDate}</td>
        <td class="p-3">
          ${isPresent 
            ? '<span class="bg-green-100 text-green-700 px-3 py-1 rounded-full text-sm font-medium">✅ Present</span>'
            : '<span class="bg-red-100 text-red-700 px-3 py-1 rounded-full text-sm font-medium">❌ Absent</span>'
          }
        </td>
      </tr>`;
  });
  
  if (allDays.length === 0) {
    table.innerHTML = '<tr><td colspan="2" class="p-3 text-center text-gray-500">No classes held yet</td></tr>';
  }
}

async function calculateAttendanceStats() {
  const daysSnap = await getDocs(collection(db, "attendance_days"));
  const totalDays = daysSnap.size;
  
  const attSnap = await getDocs(query(
    collection(db, "attendance"),
    where("email", "==", currentUser.email)
  ));
  const presentDays = attSnap.size;
  
  const percentage = totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : 0;
  
  document.getElementById("totalDays").textContent = totalDays;
  document.getElementById("presentDays").textContent = presentDays;
  document.getElementById("attendancePercent").textContent = percentage + "%";
}

// ==================== ASSIGNMENTS ====================
window.createAssignment = async () => {
  const title = document.getElementById("assignmentTitle").value.trim();
  const desc = document.getElementById("assignmentDesc").value.trim();
  const deadline = document.getElementById("assignmentDeadline").value;
  
  if (!title || !deadline) return alert("Title and deadline are required");
  
  await addDoc(collection(db, "assignments_created"), {
    title,
    description: desc,
    deadline: formatDate(deadline),
    deadlineStr: deadline,
    createdAt: new Date().toISOString(),
    createdBy: "admin"
  });
  
  document.getElementById("assignmentTitle").value = "";
  document.getElementById("assignmentDesc").value = "";
  document.getElementById("assignmentDeadline").value = "";
  
  await loadAdminAssignments();
};

async function loadAdminAssignments() {
  const container = document.getElementById("adminAssignmentsList");
  if (!container) return;
  
  container.innerHTML = "";
  
  const snap = await getDocs(collection(db, "assignments_created"));
  
  for (const docSnap of snap.docs) {
    const assignment = docSnap.data();
    const submissionsSnap = await getDocs(collection(db, "assignments_created", docSnap.id, "submissions"));
    
    container.innerHTML += `
      <div class="bg-white p-4 rounded-lg shadow">
        <div class="flex justify-between items-start">
          <div>
            <h3 class="font-bold text-lg">${assignment.title}</h3>
            <p class="text-gray-600 mt-1">${assignment.description || 'No description'}</p>
            <p class="text-sm text-red-500 font-medium mt-2">📅 Deadline: ${assignment.deadline}</p>
          </div>
          <button onclick="window.deleteAssignment('${docSnap.id}')" 
                  class="text-red-500 hover:text-red-700 text-sm">🗑️</button>
        </div>
        <div class="mt-3 border-t pt-3">
          <h4 class="font-semibold text-sm mb-2">Submissions:</h4>
          <div id="submissions-${docSnap.id}"></div>
        </div>
      </div>
    `;
    
    const submissionsContainer = document.getElementById(`submissions-${docSnap.id}`);
    if (submissionsSnap.empty) {
      submissionsContainer.innerHTML = '<p class="text-gray-400 text-sm">No students registered yet</p>';
    }
    
    submissionsSnap.forEach(subDoc => {
      const sub = subDoc.data();
      submissionsContainer.innerHTML += `
        <div class="flex items-center justify-between bg-gray-50 p-2 rounded mt-1">
          <span class="font-medium text-sm">${sub.studentName} (${sub.studentRoll})</span>
          <div class="flex items-center gap-2">
            <span class="${sub.submitted ? 'text-green-600' : 'text-yellow-600'} font-bold text-sm">
              ${sub.submitted ? '✅ Submitted' : '⏳ Pending'}
            </span>
            ${!sub.submitted ? 
              `<button onclick="window.markSubmission('${docSnap.id}', '${subDoc.id}')" 
                 class="bg-blue-500 text-white px-2 py-1 rounded text-xs hover:bg-blue-600">Mark Submitted</button>` 
              : ''}
          </div>
        </div>
      `;
    });
  }
  
  if (snap.empty) {
    container.innerHTML = '<p class="text-gray-500 text-center p-4">No assignments created yet</p>';
  }
}

window.markSubmission = async (assignmentId, submissionId) => {
  await updateDoc(doc(db, "assignments_created", assignmentId, "submissions", submissionId), {
    submitted: true,
    submittedAt: new Date().toISOString()
  });
  
  await loadAdminAssignments();
};

window.deleteAssignment = async (id) => {
  if (confirm("Delete this assignment and all submissions?")) {
    const submissionsSnap = await getDocs(collection(db, "assignments_created", id, "submissions"));
    for (const subDoc of submissionsSnap.docs) {
      await deleteDoc(doc(db, "assignments_created", id, "submissions", subDoc.id));
    }
    await deleteDoc(doc(db, "assignments_created", id));
    await loadAdminAssignments();
  }
};

async function loadStudentAssignments() {
  const container = document.getElementById("studentAssignmentsList");
  if (!container) return;
  
  container.innerHTML = "";
  
  const snap = await getDocs(collection(db, "assignments_created"));
  
  for (const docSnap of snap.docs) {
    const assignment = docSnap.data();
    const studentSubRef = doc(db, "assignments_created", docSnap.id, "submissions", currentUser.uid);
    const subDoc = await getDoc(studentSubRef);
    
    let statusHtml = '';
    if (!subDoc.exists()) {
      await setDoc(studentSubRef, {
        studentId: currentUser.uid,
        studentName: studentData?.name || "Unknown",
        studentRoll: studentData?.roll || "Unknown",
        submitted: false
      });
      statusHtml = '<span class="bg-yellow-100 text-yellow-700 px-3 py-1 rounded-full text-sm font-medium">⏳ Pending</span>';
    } else {
      const subData = subDoc.data();
      statusHtml = subData.submitted 
        ? '<span class="bg-green-100 text-green-700 px-3 py-1 rounded-full text-sm font-medium">✅ Submitted</span>'
        : '<span class="bg-yellow-100 text-yellow-700 px-3 py-1 rounded-full text-sm font-medium">⏳ Pending</span>';
    }
    
    container.innerHTML += `
      <div class="bg-white p-4 rounded-lg shadow">
        <div class="flex justify-between items-start">
          <div>
            <h3 class="font-bold text-lg">${assignment.title}</h3>
            <p class="text-gray-600 mt-1">${assignment.description || 'No description'}</p>
            <p class="text-sm text-red-500 font-medium mt-2">📅 Deadline: ${assignment.deadline}</p>
          </div>
          <div>${statusHtml}</div>
        </div>
      </div>
    `;
  }
  
  if (snap.empty) {
    container.innerHTML = '<p class="text-gray-500 text-center p-4 bg-white rounded-lg shadow">📝 No assignments yet</p>';
  }
}

// ==================== MANAGE STUDENTS (with search) ====================
window.filterStudents = async () => {
  const container = document.getElementById("manageStudentsList");
  if (!container) return;
  
  const searchTerm = (document.getElementById("studentSearch")?.value || "").toLowerCase();
  const studentsSnap = await getDocs(collection(db, "students"));
  
  let students = [];
  studentsSnap.forEach(doc => students.push({ id: doc.id, ...doc.data() }));
  
  students.sort((a, b) => (a.roll || "").localeCompare(b.roll || ""));
  
  if (searchTerm) {
    students = students.filter(s => 
      (s.name || "").toLowerCase().includes(searchTerm) ||
      (s.roll || "").toLowerCase().includes(searchTerm) ||
      (s.email || "").toLowerCase().includes(searchTerm)
    );
  }
  
  const totalDaysSnap = await getDocs(collection(db, "attendance_days"));
  const totalClasses = totalDaysSnap.size;
  
  // Build all HTML in a variable first
  let html = "";
  
  for (const student of students) {
    const attSnap = await getDocs(query(collection(db, "attendance"), where("email", "==", student.email)));
    const attendedClasses = attSnap.size;
    const percentage = totalClasses > 0 ? Math.round((attendedClasses / totalClasses) * 100) : 0;
    
    html += `
      <div class="bg-white p-4 rounded-lg shadow">
        <div class="flex justify-between items-start">
          <div>
            <h3 class="font-bold text-lg">${student.name}</h3>
            <p class="text-gray-600">📋 Roll: ${student.roll}</p>
            <p class="text-gray-600">📧 Email: ${student.email}</p>
            <p class="text-gray-600 mt-2">
              <span class="font-semibold">Attendance:</span> 
              <span class="text-indigo-600 font-bold text-lg">${attendedClasses}/${totalClasses}</span> classes
              <span class="text-sm ml-1">(${percentage}%)</span>
            </p>
            <p class="text-xs text-gray-400 mt-1">🔑 Password: ${student.password}</p>
          </div>
          <button onclick="window.removeStudent('${student.id}')" 
                  class="bg-red-500 text-white px-3 py-1 rounded-lg text-sm hover:bg-red-600 transition-colors">
            🗑️ Remove
          </button>
        </div>
      </div>
    `;
  }
  
  // Set HTML ONCE
  container.innerHTML = html || '<p class="text-gray-500 text-center p-6 bg-white rounded-lg shadow">No students found</p>';
};

window.removeStudent = async (studentId) => {
  if (confirm("Remove this student? Their attendance records will remain.")) {
    await deleteDoc(doc(db, "students", studentId));
    await filterStudents();
  }
};

// ==================== LOAD ALL STUDENTS ====================
async function loadAllStudents() {
  const table = document.getElementById("allStudentsTable");
  if (!table) return;
  
  table.innerHTML = "";
  
  const statusDoc = await getDoc(doc(db, "settings", "attendance"));
  const currentDate = statusDoc.exists() ? statusDoc.data().currentDate : getTodayDate();
  
  const studentsSnap = await getDocs(collection(db, "students"));
  
  if (studentsSnap.empty) {
    table.innerHTML = '<tr><td colspan="4" class="p-3 text-center text-gray-500">No students registered yet</td></tr>';
    return;
  }
  
  for (const docSnap of studentsSnap.docs) {
    const student = docSnap.data();
    
    const q = query(
      collection(db, "attendance"),
      where("email", "==", student.email),
      where("dateStr", "==", currentDate)
    );
    const attSnap = await getDocs(q);
    
    const todayStatus = attSnap.empty 
      ? '<span class="bg-red-100 text-red-700 px-3 py-1 rounded-full text-sm font-medium">❌ Absent</span>' 
      : '<span class="bg-green-100 text-green-700 px-3 py-1 rounded-full text-sm font-medium">✅ Present</span>';
    
    table.innerHTML += `
      <tr class="border-b hover:bg-gray-50">
        <td class="p-3 font-medium">${student.name}</td>
        <td class="p-3">${student.roll}</td>
        <td class="p-3 text-sm text-gray-600">${student.email}</td>
        <td class="p-3">${todayStatus}</td>
      </tr>`;
  }
}

// ==================== LOAD ALL ATTENDANCE ====================
async function loadAllAttendance() {
  const table = document.getElementById("allAttendanceTable");
  if (!table) return;
  
  table.innerHTML = "";
  
  const attSnap = await getDocs(collection(db, "attendance"));
  const recordsByDate = {};
  
  attSnap.forEach(docSnap => {
    const d = docSnap.data();
    const dateKey = d.dateStr || d.date;
    
    if (!recordsByDate[dateKey]) {
      recordsByDate[dateKey] = {
        formattedDate: d.date,
        records: []
      };
    }
    recordsByDate[dateKey].records.push(d);
  });
  
  const sortedDates = Object.keys(recordsByDate).sort((a, b) => b.localeCompare(a));
  
  if (sortedDates.length === 0) {
    table.innerHTML = '<tr><td colspan="3" class="p-3 text-center text-gray-500">No attendance records found</td></tr>';
    return;
  }
  
  sortedDates.forEach(dateKey => {
    const dateGroup = recordsByDate[dateKey];
    
    table.innerHTML += `
      <tr class="bg-indigo-100">
        <td colspan="3" class="p-3 font-bold text-indigo-800">
          📅 ${dateGroup.formattedDate}
          <span class="text-sm font-normal text-indigo-600 ml-2">(${dateGroup.records.length} students present)</span>
        </td>
      </tr>
    `;
    
    dateGroup.records.forEach(d => {
      table.innerHTML += `
        <tr class="border-b hover:bg-gray-50">
          <td class="p-3 pl-8">${d.name}</td>
          <td class="p-3">${d.roll}</td>
          <td class="p-3 text-sm text-gray-600">${d.email || 'N/A'}</td>
        </tr>
      `;
    });
    
    table.innerHTML += `<tr class="bg-gray-50"><td colspan="3" class="p-1"></td></tr>`;
  });
}

// ==================== CLEAR OLD ATTENDANCE ====================
window.clearOldAttendance = async () => {
  if (!confirm("Delete attendance records that don't belong to any registered student?")) return;
  
  const studentsSnap = await getDocs(collection(db, "students"));
  const validEmails = new Set();
  studentsSnap.forEach(doc => validEmails.add(doc.data().email));
  
  const attSnap = await getDocs(collection(db, "attendance"));
  let deletedCount = 0;
  
  for (const docSnap of attSnap.docs) {
    const data = docSnap.data();
    if (!data.email || !validEmails.has(data.email)) {
      await deleteDoc(doc(db, "attendance", docSnap.id));
      deletedCount++;
    }
  }
  
  alert(`Deleted ${deletedCount} old records`);
  await loadAllAttendance();
};

// ==================== LOGOUT ====================
window.logout = async () => {
  if (autoCloseTimer) clearInterval(autoCloseTimer);
  
  const role = localStorage.getItem("role");
  if (role === "student") {
    await signOut(auth);
  }
  localStorage.clear();
  window.location.href = "login.html";
};