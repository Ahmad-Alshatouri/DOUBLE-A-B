/* ==========================================================================
   Deskora v1 — Authentication & Role-Based Access Control (Admin/Member/Viewer)
   ========================================================================== */

(function (global) {
  "use strict";

  const Deskora = (global.Deskora = global.Deskora || {});

  const ROLE_INFO = {
    admin: {
      labelKey: "role_admin",
      descKey: "role_admin_desc",
      badgeClass: "role-pill-admin",
    },
    member: {
      labelKey: "role_member",
      descKey: "role_member_desc",
      badgeClass: "role-pill-member",
    },
    viewer: {
      labelKey: "role_viewer",
      descKey: "role_viewer_desc",
      badgeClass: "role-pill-viewer",
    },
  };

  function getRoleLabel(role) {
    const info = ROLE_INFO[role] || ROLE_INFO.viewer;
    return Deskora.I18n ? Deskora.I18n.t(info.labelKey) : role;
  }

  function getRoleDesc(role) {
    const info = ROLE_INFO[role] || ROLE_INFO.viewer;
    return Deskora.I18n ? Deskora.I18n.t(info.descKey) : "";
  }

  function getCurrentUser() {
    return Deskora.Store.getCurrentUser();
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

  async function restoreSession() {
    const { Store } = Deskora;
    const token = Store.getToken();
    if (!token) return null;

    if (Store.isBackendMode()) {
      try {
        const res = await Store.api("GET", "/api/auth/me");
        Store.setCurrentUser(res.user);
        await Store.syncWorkspace();
        return res.user;
      } catch (e) {
        Store.setToken("");
        Store.setCurrentUser(null);
        return null;
      }
    } else {
      const local = Store.ensureLocalFallback();
      const user = local.users.find((u) => u.id === token && u.active);
      if (user) {
        Store.setCurrentUser(user);
        await Store.syncWorkspace();
        return user;
      }
      return null;
    }
  }

  async function signIn(email, password) {
    const { Store } = Deskora;
    if (Store.isBackendMode()) {
      const res = await Store.api("POST", "/api/auth/login", { email, password });
      Store.setToken(res.token);
      Store.setCurrentUser(res.user);
      await Store.syncWorkspace();
      return res.user;
    }
    const local = Store.ensureLocalFallback();
    const u = local.users.find((x) => x.email.toLowerCase() === String(email).trim().toLowerCase());
    if (!u) throw new Error("No account found with that email.");
    if (!u.active) throw new Error("Account suspended.");
    if (u.passwordHash !== Store.hashLocal(password)) throw new Error("Incorrect password.");
    Store.setToken(u.id);
    Store.setCurrentUser(u);
    await Store.syncWorkspace();
    return u;
  }

  async function signInAsDemo(userId) {
    const { Store } = Deskora;
    if (Store.isBackendMode()) {
      const res = await Store.api("POST", "/api/auth/demo-login", { userId });
      Store.setToken(res.token);
      Store.setCurrentUser(res.user);
      await Store.syncWorkspace();
      return res.user;
    }
    const local = Store.ensureLocalFallback();
    const u = local.users.find((x) => x.id === userId && x.active);
    if (!u) throw new Error("Demo user unavailable.");
    Store.setToken(u.id);
    Store.setCurrentUser(u);
    await Store.syncWorkspace();
    return u;
  }

  async function signUp({ name, email, password, role }) {
    const { Store } = Deskora;
    if (Store.isBackendMode()) {
      const res = await Store.api("POST", "/api/auth/register", { name, email, password, role });
      Store.setToken(res.token);
      Store.setCurrentUser(res.user);
      await Store.syncWorkspace();
      return res.user;
    }
    const local = Store.ensureLocalFallback();
    const normEmail = String(email).trim().toLowerCase();
    if (local.users.some((u) => u.email.toLowerCase() === normEmail)) {
      throw new Error("Email already exists.");
    }
    const newUser = {
      id: Store.uid("usr"),
      name: String(name).trim(),
      username: normEmail.split("@")[0].replace(/[^a-z0-9_]/g, ""),
      email: normEmail,
      passwordHash: Store.hashLocal(password),
      role: ["admin", "member", "viewer"].includes(role) ? role : "member",
      title: role,
      active: true,
      theme: Store.getState().theme,
      lang: Store.getState().lang,
      createdAt: new Date().toISOString(),
    };
    local.users.push(newUser);
    Store.saveLocalFallback(local);
    Store.setToken(newUser.id);
    Store.setCurrentUser(newUser);
    await Store.syncWorkspace();
    return newUser;
  }

  function signOut() {
    Deskora.Store.setToken("");
    Deskora.Store.setCurrentUser(null);
  }

  async function renderAuthScreen(onSuccess) {
    const { Store, I18n } = Deskora;
    const { escapeHtml } = Store;
    const t = I18n.t;

    // Update static text on auth screen for active language
    const setText = (sel, text) => {
      const el = document.querySelector(sel);
      if (el) el.textContent = text;
    };
    setText(".version-pill", t("version_tag"));
    setText(".auth-tagline", t("auth_tagline"));
    setText(".demo-accounts-title", t("demo_signin_title"));
    setText("[data-auth-tab='signin']", t("signin"));
    setText("[data-auth-tab='signup']", t("signup"));
    setText("#signin-submit-btn", t("signin_btn"));
    setText("#signup-submit-btn", t("signup_btn"));

    const highlightsEl = document.getElementById("auth-highlights-list");
    if (highlightsEl) {
      highlightsEl.innerHTML = `
        <li>${escapeHtml(t("auth_h1"))}</li>
        <li>${escapeHtml(t("auth_h2"))}</li>
        <li>${escapeHtml(t("auth_h3"))}</li>
      `;
    }

    // Auth screen language switcher
    const langBtns = document.querySelectorAll("[data-auth-lang]");
    langBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-auth-lang") === I18n.getLang());
      btn.onclick = () => {
        I18n.setLang(btn.getAttribute("data-auth-lang"));
        Store.getState().lang = I18n.getLang();
        Store.saveLocalPrefs();
        renderAuthScreen(onSuccess);
      };
    });

    // Fetch demo users from backend or local fallback
    let demoUsers = [];
    if (Store.isBackendMode()) {
      try {
        const res = await Store.api("GET", "/api/auth/demo-users");
        demoUsers = res.users || [];
      } catch (e) {
        demoUsers = [];
      }
    } else {
      demoUsers = Store.ensureLocalFallback().users.filter((u) => u.active);
    }

    const demoCreds = {
      "alex@deskora.app": "admin123",
      "sam@deskora.app": "member123",
      "jamie@deskora.app": "viewer123",
    };

    const pillsContainer = document.getElementById("demo-account-pills");
    if (pillsContainer) {
      pillsContainer.innerHTML = demoUsers
        .slice(0, 4)
        .map((u) => {
          const info = ROLE_INFO[u.role] || ROLE_INFO.viewer;
          const pwHint = demoCreds[u.email] ? ` · pw: ${demoCreds[u.email]}` : "";
          return `
            <button type="button" class="demo-account-btn" data-demo-user="${escapeHtml(u.id)}">
              <div class="demo-account-meta">
                <strong>${escapeHtml(u.name)} <span class="text-muted" style="font-weight:400;">@${escapeHtml(u.username || "")}</span></strong>
                <span>${escapeHtml(u.email)}${escapeHtml(pwHint)}</span>
              </div>
              <span class="badge ${info.badgeClass}">${escapeHtml(getRoleLabel(u.role))}</span>
            </button>
          `;
        })
        .join("");

      pillsContainer.querySelectorAll("[data-demo-user]").forEach((btn) => {
        btn.onclick = async () => {
          try {
            const user = await signInAsDemo(btn.getAttribute("data-demo-user"));
            Store.showToast(`${user.name} (${getRoleLabel(user.role)})`, "success");
            onSuccess();
          } catch (err) {
            Store.showToast(err.message, "danger");
          }
        };
      });
    }

    const tabs = document.querySelectorAll("[data-auth-tab]");
    const signinForm = document.getElementById("signin-form");
    const signupForm = document.getElementById("signup-form");
    const signinErr = document.getElementById("signin-error");
    const signupErr = document.getElementById("signup-error");

    tabs.forEach((tab) => {
      tab.onclick = () => {
        const target = tab.getAttribute("data-auth-tab");
        tabs.forEach((tEl) => tEl.classList.toggle("active", tEl === tab));
        signinForm.classList.toggle("hidden", target !== "signin");
        signupForm.classList.toggle("hidden", target !== "signup");
        signinErr.classList.add("hidden");
        signupErr.classList.add("hidden");
      };
    });

    signinForm.onsubmit = async (e) => {
      e.preventDefault();
      signinErr.classList.add("hidden");
      try {
        const email = document.getElementById("signin-email").value;
        const password = document.getElementById("signin-password").value;
        const user = await signIn(email, password);
        Store.showToast(`${user.name}`, "success");
        onSuccess();
      } catch (err) {
        signinErr.textContent = err.message;
        signinErr.classList.remove("hidden");
      }
    };

    signupForm.onsubmit = async (e) => {
      e.preventDefault();
      signupErr.classList.add("hidden");
      try {
        const user = await signUp({
          name: document.getElementById("signup-name").value,
          email: document.getElementById("signup-email").value,
          password: document.getElementById("signup-password").value,
          role: document.getElementById("signup-role").value,
        });
        Store.showToast(`${user.name}`, "success");
        onSuccess();
      } catch (err) {
        signupErr.textContent = err.message;
        signupErr.classList.remove("hidden");
      }
    };
  }

  Deskora.Auth = {
    ROLE_INFO,
    getRoleLabel,
    getRoleDesc,
    getCurrentUser,
    hasRole,
    getInitials,
    restoreSession,
    signIn,
    signInAsDemo,
    signUp,
    signOut,
    renderAuthScreen,
  };
})(window);
