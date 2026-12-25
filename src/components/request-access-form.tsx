"use client";

import { FormEvent, useState } from "react";

export function RequestAccessForm() {
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/access-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: form.get("full_name"),
          email: form.get("email"),
          department: form.get("department") || null,
          requested_role: "member",
          message: form.get("message") || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Could not submit your request.");
        return;
      }
      formElement.reset();
      setNotice("Request submitted. An administrator will review it and email you if approved.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not submit your request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-stack" onSubmit={submit}>
      <label>Full name<input name="full_name" autoComplete="name" required minLength={2} maxLength={100} /></label>
      <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <label>Department<input name="department" maxLength={100} placeholder="Optional" /></label>
      <label>Message<textarea name="message" rows={3} maxLength={500} placeholder="Anything the administrator should know?" /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      <button className="button button-primary button-wide" disabled={busy}>{busy ? "Submitting..." : "Send access request"}</button>
    </form>
  );
}
