import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import { getFirestore, collection, addDoc, getDocs, doc, updateDoc } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";
import { getAuth, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyBtrPLHITnccPvM4QcG6QLw1ZwBSZ-aPh4",
  authDomain: "attendance-system-a5e4c.firebaseapp.com",
  projectId: "attendance-system-a5e4c"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

// 🔐 AUTH CHECK
onAuthStateChanged(auth, (user) => {
  if (!user) {
    window.location.href = "login.html";
  } else {
    init(user);
  }
});

function init(user) {

  const role = localStorage.getItem("role");

  document.getElementById("userRole").innerText = "Logged in as: " + role;

  // 🔥 HIDE FOR ADMIN
  if (role === "admin") {
    document.getElementById("attendanceSection").style.display = "none";
    document.getElementById("assignmentInputSection").style.display = "none";
    document.getElementById("historySection").style.display = "none";
  }

  loadAttendance();
  loadAssignments(user);
}

// ATTENDANCE
window.markAttendance = async () => {
  const name = document.getElementById("name").value;
  const roll = document.getElementById("roll").value;

  if (!name || !roll) return alert("Fill all fields");

  await addDoc(collection(db, "attendance"), {
    name, roll,
    date: new Date().toLocaleString()
  });

  loadAttendance();
};

async function loadAttendance() {
  const snap = await getDocs(collection(db, "attendance"));
  const table = document.getElementById("tableBody");
  table.innerHTML = "";

  snap.forEach(docSnap => {
    const d = docSnap.data();
    table.innerHTML += `<tr><td>${d.name}</td><td>${d.roll}</td><td>${d.date}</td></tr>`;
  });
}

// ASSIGNMENT
window.submitAssignment = async () => {

  const title = document.getElementById("assignment").value;
  const user = auth.currentUser;

  if (!title) return alert("Enter title");

  const snap = await getDocs(collection(db, "attendance"));
  let latest = null;
  snap.forEach(d => latest = d.data());

  if (!latest) return alert("Mark attendance first");

  await addDoc(collection(db, "assignments"), {
    ...latest,
    assignment: title,
    status: "Pending",
    grade: "",
    comment: "",
    email: user.email,
    time: new Date().toLocaleString()
  });

  loadAssignments(user);
};

// LOAD ASSIGNMENTS
async function loadAssignments(user) {

  const snap = await getDocs(collection(db, "assignments"));
  const table = document.getElementById("assignmentTable");
  const timeline = document.getElementById("timeline");

  table.innerHTML = "";
  timeline.innerHTML = "";

  const role = localStorage.getItem("role");

  snap.forEach(docSnap => {

    const d = docSnap.data();

    if (role === "student" && d.email !== user.email) return;

    let action = "";

    if (role === "admin") {
      action = `
        <select id="g-${docSnap.id}">
          <option>A</option>
          <option>B</option>
          <option>C</option>
        </select>
        <input id="c-${docSnap.id}" placeholder="Comment">
        <button onclick="review('${docSnap.id}')">Save</button>
      `;
    }

    table.innerHTML += `
      <tr>
        <td>${d.name}</td>
        <td>${d.assignment}</td>
        <td>${d.status}</td>
        <td>${d.grade || "-"}</td>
        <td>${d.comment || "-"}</td>
        <td>${d.time}</td>
        <td>${action}</td>
      </tr>
    `;

    if (role === "student") {
      timeline.innerHTML += `<li>📌 ${d.assignment} (${d.time})</li>`;
    }
  });
}

// REVIEW
window.review = async (id) => {
  await updateDoc(doc(db, "assignments", id), {
    grade: document.getElementById(`g-${id}`).value,
    comment: document.getElementById(`c-${id}`).value,
    status: "Reviewed"
  });

  loadAssignments(auth.currentUser);
};

// LOGOUT
window.logout = async () => {
  await signOut(auth);
  localStorage.clear();
  window.location.href = "login.html";
};