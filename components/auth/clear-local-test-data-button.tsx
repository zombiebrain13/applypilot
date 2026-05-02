"use client";

import { useState } from "react";
import { clearAllApplyPilotLocalState } from "@/lib/live-job-storage";

export function ClearLocalTestDataButton() {
  const [message, setMessage] = useState("");

  if (process.env.NODE_ENV !== "development") return null;

  function clearData() {
    clearAllApplyPilotLocalState();
    setMessage("Local test data cleared.");
    window.location.reload();
  }

  return (
    <div className="mt-3">
      <button type="button" className="ap-nav-item w-full text-left" onClick={clearData}>
        Clear local test data
      </button>
      {message ? <p className="mt-2 text-xs text-slate-600">{message}</p> : null}
    </div>
  );
}
