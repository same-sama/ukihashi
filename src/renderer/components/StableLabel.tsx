import React from 'react';

/** Size to the widest translation without adding hidden text to the button's name. */
export function StableLabel({ labels, index }: { labels: string[]; index: number }) {
  return (
    <span className="inline-grid min-w-0 items-center justify-items-center whitespace-nowrap">
      {labels.map((label, i) => (
        <span key={i} className="col-start-1 row-start-1">
          {i === index ? label : (
            <span aria-hidden="true" data-label={label} className="invisible before:content-[attr(data-label)]" />
          )}
        </span>
      ))}
    </span>
  );
}
