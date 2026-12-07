import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  formatMinutesTo12Hour,
  normalizeTimeString,
  parseTimeToMinutes,
} from "../utils/attendanceUtils";

const HOURS_12 = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES_5 = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

function extractParts(value, fallback = "09:00 AM") {
  const mins = parseTimeToMinutes(value);
  const resolved = mins !== null ? mins : parseTimeToMinutes(fallback) ?? 540;
  const h24 = Math.floor(resolved / 60);
  const minute = resolved % 60;
  const meridiem = h24 >= 12 ? "PM" : "AM";
  let hour = h24 % 12;
  if (hour === 0) hour = 12;
  return { hour, minute, meridiem };
}

function partsToString({ hour, minute, meridiem }) {
  let h24 = hour % 12;
  if (meridiem === "PM") h24 += 12;
  return formatMinutesTo12Hour(h24 * 60 + minute);
}

export default function AttendanceTimeInput({
  value = "",
  onChange,
  placeholder = "09:00 AM",
  style = {},
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState("hour"); // "hour" | "minute"
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const [draft, setDraft] = useState(() => extractParts(value, placeholder));

  const wrapperRef = useRef(null);
  const popoverRef = useRef(null);

  const openClock = () => {
    setDraft(extractParts(value, placeholder));
    setMode("hour");
    if (wrapperRef.current) {
      const rect = wrapperRef.current.getBoundingClientRect();
      const popWidth = 252;
      const popHeight = 320;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow >= popHeight || rect.top < popHeight
          ? Math.min(window.innerHeight - popHeight - 8, rect.bottom + 6)
          : Math.max(8, rect.top - popHeight - 6);
      const left = Math.max(8, Math.min(window.innerWidth - popWidth - 8, rect.left));
      setCoords({ top, left });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (
        wrapperRef.current?.contains(e.target) ||
        popoverRef.current?.contains(e.target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleEscape = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  const commitDraft = (nextDraft, closeAfter = false) => {
    setDraft(nextDraft);
    onChange(partsToString(nextDraft));
    if (closeAfter) setOpen(false);
  };

  const handleSetNow = () => {
    const now = new Date();
    const totalMins = now.getHours() * 60 + now.getMinutes();
    const formatted = formatMinutesTo12Hour(totalMins);
    setDraft(extractParts(formatted, placeholder));
    onChange(formatted);
    setOpen(false);
  };

  const handleClear = () => {
    onChange("");
    setOpen(false);
  };

  const dialItems = mode === "hour" ? HOURS_12 : MINUTES_5;
  const activeAngle =
    mode === "hour"
      ? ((draft.hour % 12) / 12) * 360
      : (draft.minute / 60) * 360;

  return (
    <div ref={wrapperRef} style={{ ...styles.wrapper, ...style }}>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          if (!String(value || "").trim()) return;
          const mins = parseTimeToMinutes(value);
          if (mins !== null) {
            const norm = normalizeTimeString(value);
            if (norm !== value) onChange(norm);
          }
        }}
        placeholder={placeholder}
        style={styles.input}
      />
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openClock())}
        style={{
          ...styles.clockBtn,
          backgroundColor: open ? "#e0e7ff" : "#f8fafc",
          color: open ? "#4338ca" : "#475569",
        }}
        title="Pick time from clock"
        aria-label="Open clock time picker"
      >
        🕒
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              ...styles.popover,
              top: `${coords.top}px`,
              left: `${coords.left}px`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Digital Header + AM/PM */}
            <div style={styles.popHeader}>
              <div style={styles.digitalTime}>
                <button
                  type="button"
                  onClick={() => setMode("hour")}
                  style={{
                    ...styles.digitalSeg,
                    backgroundColor: mode === "hour" ? "#eef2ff" : "transparent",
                    color: mode === "hour" ? "#4338ca" : "#0f172a",
                  }}
                >
                  {String(draft.hour).padStart(2, "0")}
                </button>
                <span style={{ fontWeight: 800, color: "#64748b" }}>:</span>
                <button
                  type="button"
                  onClick={() => setMode("minute")}
                  style={{
                    ...styles.digitalSeg,
                    backgroundColor: mode === "minute" ? "#eef2ff" : "transparent",
                    color: mode === "minute" ? "#4338ca" : "#0f172a",
                  }}
                >
                  {String(draft.minute).padStart(2, "0")}
                </button>
              </div>

              <div style={styles.meridiemGroup}>
                {["AM", "PM"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => commitDraft({ ...draft, meridiem: m })}
                    style={{
                      ...styles.meridiemBtn,
                      backgroundColor: draft.meridiem === m ? "#0f172a" : "#f1f5f9",
                      color: draft.meridiem === m ? "#ffffff" : "#475569",
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Analog Clock Dial */}
            <div style={styles.dialWrap}>
              <div style={styles.dialFace}>
                {/* Clock Hand */}
                <div
                  style={{
                    ...styles.hand,
                    transform: `rotate(${activeAngle}deg)`,
                  }}
                >
                  <div style={styles.handTip} />
                </div>
                <div style={styles.centerDot} />

                {dialItems.map((num, idx) => {
                  const angleDeg = idx * 30;
                  const rad = ((angleDeg - 90) * Math.PI) / 180;
                  const radius = 68;
                  const cx = 92 + Math.cos(rad) * radius;
                  const cy = 92 + Math.sin(rad) * radius;
                  const isSelected =
                    mode === "hour" ? draft.hour === num : draft.minute === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      onClick={() => {
                        if (mode === "hour") {
                          commitDraft({ ...draft, hour: num });
                          setMode("minute");
                        } else {
                          commitDraft({ ...draft, minute: num });
                        }
                      }}
                      style={{
                        ...styles.dialNum,
                        left: `${cx}px`,
                        top: `${cy}px`,
                        backgroundColor: isSelected ? "#4f46e5" : "transparent",
                        color: isSelected ? "#ffffff" : "#1e293b",
                        fontWeight: isSelected ? 800 : 600,
                      }}
                    >
                      {mode === "minute" ? String(num).padStart(2, "0") : num}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer Controls */}
            <div style={styles.popFooter}>
              <button type="button" onClick={handleSetNow} style={styles.nowBtn}>
                Now
              </button>
              <button type="button" onClick={handleClear} style={styles.clearBtn}>
                Clear
              </button>
              <button
                type="button"
                onClick={() => commitDraft(draft, true)}
                style={styles.doneBtn}
              >
                Done
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

const styles = {
  wrapper: {
    display: "inline-flex",
    alignItems: "center",
    border: "1px solid #cbd5e1",
    borderRadius: "8px",
    backgroundColor: "#ffffff",
    overflow: "hidden",
    width: "118px",
    boxSizing: "border-box",
  },
  input: {
    width: "84px",
    minWidth: 0,
    padding: "5px 6px",
    border: "none",
    fontSize: "11.5px",
    fontWeight: 600,
    color: "#0f172a",
    outline: "none",
    textAlign: "center",
    backgroundColor: "transparent",
  },
  clockBtn: {
    width: "32px",
    height: "28px",
    border: "none",
    borderLeft: "1px solid #e2e8f0",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "13px",
    flexShrink: 0,
  },
  popover: {
    position: "fixed",
    width: "252px",
    backgroundColor: "#ffffff",
    borderRadius: "14px",
    border: "1px solid #e2e8f0",
    boxShadow: "0 18px 40px rgba(15, 23, 42, 0.22)",
    padding: "12px",
    zIndex: 1000010,
    boxSizing: "border-box",
    fontFamily: "system-ui, -apple-system, sans-serif",
  },
  popHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "10px",
  },
  digitalTime: {
    display: "flex",
    alignItems: "center",
    gap: "2px",
  },
  digitalSeg: {
    border: "none",
    borderRadius: "8px",
    padding: "4px 8px",
    fontSize: "18px",
    fontWeight: 800,
    cursor: "pointer",
  },
  meridiemGroup: {
    display: "flex",
    gap: "4px",
  },
  meridiemBtn: {
    border: "none",
    borderRadius: "7px",
    padding: "5px 9px",
    fontSize: "11px",
    fontWeight: 800,
    cursor: "pointer",
  },
  dialWrap: {
    display: "flex",
    justifyContent: "center",
    padding: "4px 0",
  },
  dialFace: {
    position: "relative",
    width: "184px",
    height: "184px",
    borderRadius: "999px",
    backgroundColor: "#f8fafc",
    border: "1px solid #e2e8f0",
  },
  centerDot: {
    position: "absolute",
    width: "8px",
    height: "8px",
    borderRadius: "999px",
    backgroundColor: "#4f46e5",
    left: "88px",
    top: "88px",
    zIndex: 2,
  },
  hand: {
    position: "absolute",
    left: "91px",
    top: "30px",
    width: "2px",
    height: "62px",
    backgroundColor: "#6366f1",
    transformOrigin: "1px 62px",
    zIndex: 1,
  },
  handTip: {
    width: "6px",
    height: "6px",
    borderRadius: "999px",
    backgroundColor: "#4f46e5",
    position: "relative",
    left: "-2px",
    top: "-3px",
  },
  dialNum: {
    position: "absolute",
    width: "28px",
    height: "28px",
    marginLeft: "-14px",
    marginTop: "-14px",
    borderRadius: "999px",
    border: "none",
    fontSize: "11.5px",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 3,
  },
  popFooter: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "6px",
    marginTop: "10px",
    paddingTop: "8px",
    borderTop: "1px solid #f1f5f9",
  },
  nowBtn: {
    border: "1px solid #c7d2fe",
    backgroundColor: "#eef2ff",
    color: "#4338ca",
    borderRadius: "7px",
    padding: "5px 10px",
    fontSize: "11.5px",
    fontWeight: 700,
    cursor: "pointer",
  },
  clearBtn: {
    border: "1px solid #e2e8f0",
    backgroundColor: "#ffffff",
    color: "#64748b",
    borderRadius: "7px",
    padding: "5px 10px",
    fontSize: "11.5px",
    fontWeight: 700,
    cursor: "pointer",
  },
  doneBtn: {
    border: "none",
    backgroundColor: "#0f172a",
    color: "#ffffff",
    borderRadius: "7px",
    padding: "5px 12px",
    fontSize: "11.5px",
    fontWeight: 700,
    cursor: "pointer",
  },
};
