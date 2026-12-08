import React, { useEffect, useState } from 'react';
import { apiFetch } from '../services/api';

export default function AIChatWidget() {
  const [messages, setMessages] = useState([]);
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);

  const loadHistory = async () => {
    try {
      const data = await apiFetch('/api/admin/ai-chat/history');
      setMessages(data);
    } catch {
      // ignore if unauthenticated
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const sendPrompt = async (textToSend) => {
    const q = (textToSend ?? prompt).trim();
    if (!q) return;
    setSending(true);
    setPrompt('');
    try {
      const res = await apiFetch('/api/admin/ai-chat', {
        method: 'POST',
        body: JSON.stringify({ prompt: q, session_id: 'kpc-portal' }),
      });
      setMessages((prev) => [
        ...prev,
        { id: Date.now(), prompt: q, response: res.reply, provider: res.provider },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: Date.now(), prompt: q, response: `Error: ${err.message}`, provider: 'error' },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="kpc-card p-3">
      <div className="d-flex justify-content-between align-items-center border-bottom pb-2 mb-3">
        <div>
          <h6 className="fw-bold text-kpc-navy mb-0">
            <i className="bi bi-robot text-kpc-cobalt me-2"></i>KPC Engineering &amp; ERP AI Assistant
          </h6>
          <small className="text-muted">
            Ask about Burma Teak vs Aluminium 6061, shrinkage allowances, CAD formats, GST 8480, or order status.
          </small>
        </div>
        <span className="badge bg-kpc-navy">Live Context Enabled</span>
      </div>

      <div className="d-flex flex-wrap gap-2 mb-3">
        {[
          'Compare Burma Teak vs Aluminium 6061',
          'What is my live order stage?',
          'Explain GST & HSN 8480 billing',
        ].map((chip) => (
          <button
            key={chip}
            type="button"
            className="btn btn-sm btn-outline-kpc-navy"
            onClick={() => sendPrompt(chip)}
          >
            {chip}
          </button>
        ))}
      </div>

      <div
        className="border rounded p-3 bg-light mb-3"
        style={{ height: '270px', overflowY: 'auto' }}
      >
        {messages.length === 0 ? (
          <div className="text-center text-muted small mt-5">
            Ask any foundry pattern engineering or ERP question to begin.
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="mb-3">
              <div className="d-flex justify-content-end mb-1">
                <div className="bg-kpc-navy text-white rounded px-3 py-2 small" style={{ maxWidth: '80%' }}>
                  {m.prompt}
                </div>
              </div>
              <div className="d-flex justify-content-start">
                <div className="bg-white border rounded px-3 py-2 small" style={{ maxWidth: '85%', whiteSpace: 'pre-line' }}>
                  <div className="fw-bold text-kpc-cobalt font-mono mb-1" style={{ fontSize: '0.72rem' }}>
                    KPC AI ({m.provider})
                  </div>
                  {m.response}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendPrompt();
        }}
        className="input-group"
      >
        <input
          type="text"
          className="form-control"
          placeholder="Ask KPC AI about tolerances, materials, quotes, or order tracking..."
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          disabled={sending}
        />
        <button type="submit" disabled={sending} className="btn btn-kpc-cobalt">
          {sending ? 'Thinking...' : 'Ask AI'}
        </button>
      </form>
    </div>
  );
}
