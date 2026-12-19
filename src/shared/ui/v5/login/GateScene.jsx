"use client";
import { useEffect, useRef, useState } from 'react';
import { startGateScene } from './gate-scene.js';
import './login.css';

export default function GateScene({ fallback = false, initiallyPaused = false, desktopOnly = false }) {
  const canvas = useRef(null);
  const controller = useRef(null);
  const pausePreference = useRef(initiallyPaused);
  const [mode, setMode] = useState('css');
  const [paused, setPaused] = useState(initiallyPaused);

  useEffect(() => {
    // Don't allocate an off-screen WebGL context on narrow sign-in screens.
    const compact = desktopOnly ? window.matchMedia?.('(max-width: 760px)') : null;
    const syncScene = () => {
      controller.current?.destroy();
      controller.current = null;
      if (compact?.matches) return;
      controller.current = startGateScene(canvas.current, { fallback, paused: pausePreference.current, onMode: setMode });
    };
    syncScene();
    compact?.addEventListener('change', syncScene);
    return () => {
      compact?.removeEventListener('change', syncScene);
      controller.current?.destroy();
      controller.current = null;
    };
  }, [fallback, desktopOnly]);

  const toggle = () => {
    pausePreference.current = !paused;
    setPaused(!paused);
    controller.current?.setPaused(!paused);
  };
  const label = paused ? 'Resume animation' : 'Pause animation';
  return (
    <div className="v5-gate-scene" data-renderer={mode}>
      <div className="v5-gate-fallback" aria-hidden="true"><div className="v5-gate-arch"><div className="v5-gate-leaf" /></div></div>
      <canvas ref={canvas} aria-hidden="true" className="v5-gate-canvas" />
      {mode === 'webgl' && (
        <button type="button" className="v5-gate-pause" title={label} aria-pressed={paused} onClick={toggle}>
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="currentColor">
            <path d={paused ? 'M6 3 17 10 6 17Z' : 'M5 3H8V17H5ZM12 3H15V17H12Z'} />
          </svg>
          <span className="sr-only">{label}</span>
        </button>
      )}
    </div>
  );
}
