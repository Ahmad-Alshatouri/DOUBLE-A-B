/* ==========================================================================
   Deskora v0 — Authentication & Role-Based Access Control (RBAC)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const ROLE_INFO = {
    admin: {
      label: "Admin",
      badgeClass: "role-pill-admin",
      description: "Full workspace access, user & role management, audit logs, backups.",
    },
    staff: {
      label: "Staff",
      badgeClass: "role-pill-staff",
      description: "Personal workspace plus shared team content & team directory.",
    },
    user: {
      label: "User",
      badgeClass: "role-pill-user",
      description: "Personal productivity workspace and read-only shared resources.",
    },
  };

  function getCurrentUser() {
    const state = Deskora.Store.getState();
    if (!state.session || !state.session.userId) return null;
    const user = state.users.find((u) => u.id === state.session.userId);
    if (!user || !user.active) return null;
    return user;
  }

  function signIn(email, password) {
    const state = Deskora.Store.getState();
    const normEmail = String(email || "").trim().toLowerCase();
    const user = state.users.find((u) => u.email.toLowerCase() === normEmail);
    if (!user) {
      return { ok: false, error: "No account found with that email." };
    }
    if (!user.active) {
      return { ok: false, error: "This account has been deactivated by an Admin." };
    }
    if (user.passwordHash !== Deskora.Store.hashPassword(password)) {
      return { ok: false, error: "Incorrect password." };
    }
    state.session = { userId: user.id, signedInAt: new Date().toISOString() };
    Deskora.Store.saveState();
    Deskora.Store.logAudit("SIGN_IN", `${user.email} (${user.role})`);
    return { ok: true, user };
  }

  function signInAsDemo(userId) {
    const state = Deskora.Store.getState();
    const user = state.users.find((u) => u.id === userId);
    if (!user || !user.active) {
      return { ok: false, error: "Demo account is unavailable or deactivated." };
    }
    state.session = { userId: user.id, signedInAt: new Date().toISOString() };
    Deskora.Store.saveState();
    Deskora.Store.logAudit("DEMO_SIGN_IN", `${user.email} (${user.role})`);
    return { ok: true, user };
  }

  function signUp({ name, email, password, role }) {
    const state = Deskora.Store.getState();
    const cleanName = String(name || "").trim();
    const normEmail = String(email || "").trim().toLowerCase();
    const cleanPass = String(password || "");
    const allowedRole = ["admin", "staff", "user"].includes(role) ? role : "user";

    if (cleanName.length < 2) {
      return { ok: false, error: "Please enter your full name (at least 2 characters)." };
    }
    if (!normEmail.includes("@") || !normEmail.includes(".")) {
      return { ok: false, error: "Please enter a valid email address." };
    }
    if (cleanPass.length < 4) {
      return { ok: false, error: "Password must be at least 4 characters." };
    }
    if (state.users.some((u) => u.email.toLowerCase() === normEmail)) {
      return { ok: false, error: "An account with this email already exists." };
    }

    const newUser = {
      id: Deskora.Store.uid("usr"),
      name: cleanName,
      email: normEmail,
      passwordHash: Deskora.Store.hashPassword(cleanPass),
      role: allowedRole,
      title: ROLE_INFO[allowedRole].label,
      active: true,
      createdAt: new Date().toISOString(),
    };

    state.users.push(newUser);
    state.session = { userId: newUser.id, signedInAt: new Date().toISOString() };
    Deskora.Store.saveState();
    Deskora.Store.logAudit("USER_REGISTERED", `${newUser.email} (${newUser.role})`);
    return { ok: true, user: newUser };
  }

  function signOut() {
    const state = Deskora.Store.getState();
    const current = getCurrentUser();
    if (current) {
      Deskora.Store.logAudit("SIGN_OUT", current.email);
    }
    state.session = null;
    Deskora.Store.saveState();
  }

  function hasRole(roles) {
    const user = getCurrentUser();
    if (!user) return false;
    return Array.isArray(roles) ? roles.includes(user.role) : user.role === roles;
  }

  function getInitials(name) {
    const parts = String(name || "?").trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function renderAuthScreen(onSuccess) {
    const state = Deskora.Store.getState();
    const { escapeHtml } = Deskora.Store;

    const pillsContainer = document.getElementById("demo-account-pills");
    if (pillsContainer) {
      const demoCreds = {
        "alex@deskora.app": "admin123",
        "sam@deskora.app": "staff123",
        "jamie@deskora.app": "user123",
      };
      pillsContainer.innerHTML = state.users
        .filter((u) => u.active)
        .slice(0, 4)
        .map((u) => {
          const info = ROLE_INFO[u.role] || ROLE_INFO.user;
          const pwHint = demoCreds[u.email] ? ` · pw: ${demoCreds[u.email]}` : "";
          return `
            <button type="button" class="demo-account-btn" data-demo-user="${escapeHtml(u.id)}">
              <div class="demo-account-meta">
                <strong>${escapeHtml(u.name)}</strong>
                <span>${escapeHtml(u.email)}${escapeHtml(pwHint)}</span>
              </div>
              <span class="badge ${info.badgeClass}">${escapeHtml(info.label)}</span>
            </button>
          `;
        })
        .join("");

      pillsContainer.querySelectorAll("[data-demo-user]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const res = signInAsDemo(btn.getAttribute("data-demo-user"));
          if (res.ok) {
            Deskora.Store.showToast(`Signed in as ${res.user.name} (${res.user.role})`, "success");
            onSuccess();
          } else {
            Deskora.Store.showToast(res.error, "danger");
          }
        });
      });
    }

    // Tabs switching
    const tabs = document.querySelectorAll("[data-auth-tab]");
    const signinForm = document.getElementById("signin-form");
    const signupForm = document.getElementById("signup-form");
    const signinErr = document.getElementById("signin-error");
    const signupErr = document.getElementById("signup-error");

    tabs.forEach((tab) => {
      tab.onclick = () => {
        const target = tab.getAttribute("data-auth-tab");
        tabs.forEach((t) => t.classList.toggle("active", t === tab));
        signinForm.classList.toggle("hidden", target !== "signin");
        signupForm.classList.toggle("hidden", target !== "signup");
        signinErr.classList.add("hidden");
        signupErr.classList.add("hidden");
      };
    });

    signinForm.onsubmit = (e) => {
      e.preventDefault();
      signinErr.classList.add("hidden");
      const email = document.getElementById("signin-email").value;
      const password = document.getElementById("signin-password").value;
      const res = signIn(email, password);
      if (!res.ok) {
        signinErr.textContent = res.error;
        signinErr.classList.remove("hidden");
        return;
      }
      Deskora.Store.showToast(`Welcome back, ${res.user.name}!`, "success");
      onSuccess();
    };

    signupForm.onsubmit = (e) => {
      e.preventDefault();
      signupErr.classList.add("hidden");
      const name = document.getElementById("signup-name").value;
      const email = document.getElementById("signup-email").value;
      const password = document.getElementById("signup-password").value;
      const role = document.getElementById("signup-role").value;
      const res = signUp({ name, email, password, role });
      if (!res.ok) {
        signupErr.textContent = res.error;
        signupErr.classList.remove("hidden");
        return;
      }
      Deskora.Store.showToast(`Account created for ${res.user.name}!`, "success");
      onSuccess();
    };
  }

  Deskora.Auth = {
    ROLE_INFO,
    getCurrentUser,
    signIn,
    signInAsDemo,
    signUp,
    signOut,
    hasRole,
    getInitials,
    renderAuthScreen,
  };
})(window);
