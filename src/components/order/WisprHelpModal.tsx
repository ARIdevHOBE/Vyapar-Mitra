'use client';

import { useEffect, useRef } from 'react';
import { InfoCircleIcon } from '../AlertIcons';

interface WisprHelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function WisprHelpModal({ open, onClose }: WisprHelpModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="wispr-help-title"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        backgroundColor: 'rgba(23, 33, 43, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        className="card stack-16"
        style={{ width: '100%', maxWidth: '520px', maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <h2 id="wispr-help-title" className="section-title" style={{ margin: 0 }}>
            Using Wispr Flow with OrderFlow
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <ol style={{ margin: 0, paddingLeft: '20px' }} className="stack-16">
          <li>Click or focus the Order instruction field (or an item correction field).</li>
          <li>Hold or press your configured Wispr Flow shortcut on Windows.</li>
          <li>Speak the customer, items, quantities, units, discount, and delivery instructions in English, Hindi, or Hinglish.</li>
          <li>Release or finish dictation so Wispr Flow inserts the text at your cursor.</li>
          <li>Inspect the inserted text, edit if needed, then press <strong>Review order</strong>.</li>
        </ol>

        <div className="alert alert-info">
          <InfoCircleIcon />
          <span className="alert-body">
            If nothing appears: verify Wispr Flow is running, microphone permissions are allowed in Windows, and your Flow shortcut and language settings (English / Hindi / Hinglish) are active. You can always type or edit directly with the keyboard.
          </span>
        </div>
      </div>
    </div>
  );
}
