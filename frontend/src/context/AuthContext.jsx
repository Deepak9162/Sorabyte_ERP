import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import api, { cancelAllPendingRequests } from "../services/api";
import { clearAllQueryCache } from "../lib/queryClient";

const AuthContext = createContext();

// Heartbeat interval: 90 seconds
const HEARTBEAT_INTERVAL = 90_000;

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const heartbeatRef = useRef(null);
  const lastActivityTimeRef = useRef(0);

  const sendHeartbeat = async () => {
    try {
      await api.post("/auth/heartbeat");
    } catch {
      // silent
    }
  };

  const stopHeartbeat = () => {
    if (heartbeatRef.current) {
      clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
  };

  const startHeartbeat = () => {
    stopHeartbeat();
    setTimeout(sendHeartbeat, 0);
    heartbeatRef.current = setInterval(sendHeartbeat, HEARTBEAT_INTERVAL);
  };

  const clearLocalSession = (isInactive = false) => {
    cancelAllPendingRequests();
    clearAllQueryCache();
    stopHeartbeat();
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    if (isInactive) {
      localStorage.setItem("inactivityLogout", "true");
    }
    setUser(null);
  };

  useEffect(() => {
    let active = true;

    // Verify stored token against the server on boot instead of trusting localStorage.user
    const checkLoggedIn = async () => {
      const token = localStorage.getItem("token");
      if (!token) {
        if (active) setLoading(false);
        return;
      }

      try {
        const res = await api.get("/auth/me");
        const serverUser = res.data?.data;
        if (active && serverUser) {
          const normalized = {
            id: serverUser._id || serverUser.id,
            name: serverUser.name,
            email: serverUser.email,
            loginId: serverUser.loginId,
            role: serverUser.role,
            photo: serverUser.photo || "",
            ...(serverUser.role === "student"
              ? {
                  studentId: serverUser.studentId || serverUser.loginId,
                  className: serverUser.className || "",
                  section: serverUser.section || "",
                  rollNumber: serverUser.rollNumber || "",
                  session: serverUser.session || "",
                }
              : {}),
          };
          localStorage.setItem("user", JSON.stringify(normalized));
          setUser(normalized);
          startHeartbeat();
        }
      } catch (err) {
        const status = err?.response?.status;
        if (active && (status === 401 || status === 403)) {
          clearLocalSession(false);
        } else if (active) {
          // Network/offline transient fallback: restore cached user safely (backend still enforces auth)
          try {
            const cached = localStorage.getItem("user");
            if (cached) setUser(JSON.parse(cached));
          } catch {
            clearLocalSession(false);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    checkLoggedIn();

    // Global 401 session-expired listener triggered by api.js interceptor
    const handleForceLogout = () => {
      clearLocalSession(false);
      navigate("/login", { replace: true });
    };
    window.addEventListener("lfes:session-expired", handleForceLogout);

    // Presence-only offline update on unload (does NOT revoke tokenVersion so page refresh stays signed in)
    const handleUnload = () => {
      const token = localStorage.getItem("token");
      if (token) {
        const baseURL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
        try {
          fetch(`${baseURL}/auth/offline`, {
            method: "POST",
            keepalive: true,
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: "{}",
          }).catch(() => {});
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("beforeunload", handleUnload);

    return () => {
      active = false;
      stopHeartbeat();
      window.removeEventListener("lfes:session-expired", handleForceLogout);
      window.removeEventListener("beforeunload", handleUnload);
    };
  }, []);

  const login = async (identifier, password) => {
    try {
      const trimmed = String(identifier || "").trim();
      const payload = trimmed.includes("@")
        ? { identifier: trimmed.toLowerCase(), email: trimmed.toLowerCase(), password }
        : { identifier: trimmed.toUpperCase(), loginId: trimmed.toUpperCase(), password };
      const response = await api.post("/auth/login", payload);
      const { token, user: loggedInUser } = response.data.data;

      clearAllQueryCache();
      localStorage.setItem("token", token);
      localStorage.setItem("user", JSON.stringify(loggedInUser));
      setUser(loggedInUser);
      startHeartbeat();

      return loggedInUser;
    } catch (error) {
      throw error.response?.data?.message || "Login failed";
    }
  };

  const logout = (isInactive = false) => {
    const token = localStorage.getItem("token");
    clearLocalSession(isInactive);
    navigate("/login");

    // Fire server-side logout to revoke tokenVersion & mark offline
    if (token) {
      const baseURL = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";
      fetch(`${baseURL}/auth/logout`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: "{}",
      }).catch(() => {});
    }
  };

  // Inactivity auto-logout: 15 minutes (900,000 ms)
  const INACTIVITY_TIMEOUT = 15 * 60 * 1000;
  const inactivityTimerRef = useRef(null);

  const resetInactivityTimer = () => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }
    if (user) {
      inactivityTimerRef.current = setTimeout(() => {
        logout(true);
      }, INACTIVITY_TIMEOUT);
    }
  };

  useEffect(() => {
    if (user) {
      const events = ["mousemove", "mousedown", "keypress", "scroll", "touchstart"];

      const handleActivity = () => {
        const now = Date.now();
        if (now - lastActivityTimeRef.current > 5000) {
          lastActivityTimeRef.current = now;
          resetInactivityTimer();
        }
      };

      events.forEach((event) => {
        window.addEventListener(event, handleActivity, { passive: true });
      });

      resetInactivityTimer();

      return () => {
        events.forEach((event) => {
          window.removeEventListener(event, handleActivity);
        });
        if (inactivityTimerRef.current) {
          clearTimeout(inactivityTimerRef.current);
        }
      };
    }
  }, [user]);

  const updateUser = (patch) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem("user", JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  return (
    <AuthContext.Provider value={{ user, login, logout, updateUser, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
