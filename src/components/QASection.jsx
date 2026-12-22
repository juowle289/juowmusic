import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function QASection({ items, accentColor }) {
  const [openIndex, setOpenIndex] = useState(null);

  // Nothing to ask -> no Q&A block (and no empty heading).
  if (!items?.length) return null;

  return (
    <section
      id="qa"
      className="QapsA scroll-mt-24 border-b-[0.3em] px-4 py-12 sm:px-8 md:w-3/5 md:px-0"
      style={accentColor ? { borderBottomColor: accentColor } : undefined}
    >
      <h2 className="section-heading mb-8 text-detail-fg">Q&amp;A</h2>

      <div className="mx-auto max-w-3xl space-y-3">
        {items.map((item, index) => {
          const isOpen = openIndex === index;
          return (
            <div key={index} className="overflow-hidden rounded-[2px] border border-detail-fg/10">
              <button
                type="button"
                onClick={() => setOpenIndex(isOpen ? null : index)}
                className={cn(
                  'flex w-full items-center justify-between gap-4 px-4 py-4 text-left transition-colors',
                  isOpen ? 'bg-detail-fg text-detail hover:bg-juow-accent hover:text-black' : 'bg-detail-card text-detail-fg hover:bg-detail-fg/5',
                )}
              >
                <span className="font-medium">{item.question}</span>
                <ChevronDown className={cn('size-5 shrink-0 transition-transform', isOpen && 'rotate-180')} />
              </button>
              {isOpen && (
                <div
                  className="border-t border-detail-fg/10 bg-detail-card px-4 py-4 text-detail-fg [&_p]:leading-relaxed"
                  dangerouslySetInnerHTML={{ __html: item.answerHtml }}
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
