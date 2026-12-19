"use client";

import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Modal from "@/shared/ui/components/Modal";
import Button from "@/shared/ui/components/Button";
import Textarea from "@/shared/ui/components/Textarea";
import api from "@/shared/utils/api";

/**
 * iFlow Cookie Authentication Modal
 * User pastes browser cookie to get fresh API key
 *
 * The import reply is parsed strictly on every status, 204/205 included: an
 * empty or malformed body is an error, never a success. A successful JSON
 * `null` is still a success.
 */
export default function IFlowCookieModal({ isOpen, onSuccess, onClose }) {
  const [cookie, setCookie] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(false);
  const successTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(successTimerRef.current), []);
  useEffect(() => {
    if (!isOpen) {
      clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
  }, [isOpen]);

  const handleSubmit = async () => {
    if (!cookie.trim()) {
      setError("Please paste your cookie");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      await api.post("/api/oauth/iflow/cookie", { cookie: cookie.trim() }, { strictJson: true, parseEmptyJson: true }).catch((err) => {
        // Only HTTP failures carry `body`; transport and parse errors keep their own message.
        if (err.body === undefined) throw err;
        // No `?.`: a rejected `null` body has always surfaced as its property-read error.
        throw new Error(err.body.error || "Authentication failed");
      });

      setSuccess(true);
      successTimerRef.current = setTimeout(() => {
        onSuccess?.();
        handleClose();
      }, 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    clearTimeout(successTimerRef.current);
    successTimerRef.current = null;
    setCookie("");
    setError(null);
    setSuccess(false);
    onClose?.();
  };

  return (
    <Modal surfaceClassName="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" open={isOpen} onClose={handleClose} title="iFlow Cookie Authentication" size="sm">
      <div className="flex flex-col gap-3">
        {success ? (
          <div className="flex flex-col items-center gap-3 py-3 text-center">
            <span className="flex size-9 items-center justify-center rounded-dd-lg bg-dd-success/10 text-dd-success">
              <span className="material-symbols-outlined text-[24px] leading-none" aria-hidden="true">check_circle</span>
            </span>
            <p className="text-sm font-semibold text-dd-text">Authentication successful!</p>
            <p className="text-[13px] text-dd-muted">Fresh API key obtained</p>
          </div>
        ) : (
          <>
            <p className="text-[13px] text-dd-muted">
              Paste a cookie string from{" "}
              <a
                href="https://platform.iflow.cn"
                target="_blank"
                rel="noopener noreferrer"
                className="text-dd-accent underline outline-none focus-visible:shadow-dd-focus"
              >
                platform.iflow.cn
              </a>{" "}
              that includes <code>BXAuth</code> to get a fresh API key.
            </p>

            <Textarea
              label="Cookie string"
              value={cookie}
              onChange={(e) => setCookie(e.target.value)}
              placeholder="BXAuth=xxx; ..."
              rows={3}
              disabled={loading}
              error={error || undefined}
            />

            <Disclosure title="Where to find the cookie" icon="help">
              <ol className="list-decimal space-y-1 pl-5 text-xs text-dd-muted">
                <li>Sign in to platform.iflow.cn.</li>
                <li>Open DevTools (F12) and select Application or Storage, then Cookies.</li>
                <li>Copy the entire cookie string, including BXAuth.</li>
              </ol>
            </Disclosure>

            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={handleClose} disabled={loading}>Cancel</Button>
              <Button size="sm" variant="primary" onClick={handleSubmit} loading={loading} icon="key">Authenticate</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

IFlowCookieModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onSuccess: PropTypes.func,
  onClose: PropTypes.func,
};
