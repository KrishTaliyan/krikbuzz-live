import { useId, useRef } from 'react';

// Accessible tabs: Left/Right/Home/End move between tabs, and only the active tab is in the
// Tab order (the WAI-ARIA tabs pattern). A tab can have a `shortLabel` for narrow phone screens.
export default function Tabs({ tabs, activeId, onChange, label }) {
  const baseId = useId();
  const buttonRefs = useRef({});

  function handleKeyDown(event, index) {
    const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
    if (!(event.key in moves)) return;
    event.preventDefault();
    const next = tabs[(moves[event.key] + tabs.length) % tabs.length];
    onChange(next.id);
    buttonRefs.current[next.id]?.focus();
  }

  const active = tabs.find((tab) => tab.id === activeId);

  return (
    <div>
      <div role="tablist" aria-label={label} className="flex gap-1 rounded-2xl border border-ink-700 bg-ink-900/80 p-1">
        {tabs.map((tab, index) => {
          const selected = tab.id === activeId;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                buttonRefs.current[tab.id] = element;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(tab.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={`flex-1 rounded-xl px-2 py-2 text-sm font-semibold whitespace-nowrap transition-colors sm:px-3 ${
                selected ? 'bg-ink-800 text-neon-400 shadow-sm ring-1 ring-ink-600/70' : 'text-ink-300 hover:bg-ink-800/50 hover:text-white'
              }`}
            >
              {tab.shortLabel ? (
                <>
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </>
              ) : (
                tab.label
              )}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-panel-${activeId}`}
        aria-labelledby={`${baseId}-tab-${activeId}`}
        tabIndex={0}
        className="mt-4 rounded-2xl"
      >
        {active?.content}
      </div>
    </div>
  );
}
