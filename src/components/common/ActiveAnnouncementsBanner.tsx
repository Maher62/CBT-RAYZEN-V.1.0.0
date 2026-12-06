import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { ExamAnnouncementItem } from '../../types';
import { Megaphone, AlertTriangle } from 'lucide-react';

export const ActiveAnnouncementsBanner: React.FC = () => {
  const [items, setItems] = useState<ExamAnnouncementItem[]>([]);

  useEffect(() => {
    api
      .getActiveAnnouncements()
      .then((data) => setItems(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="space-y-2.5">
      {items.slice(0, 3).map((ann) => {
        const isUrgent = ann.priority === 'URGENT';
        const isImportant = ann.priority === 'IMPORTANT';
        return (
          <div
            key={ann.id}
            className={`rounded-xl border p-4 flex items-start gap-3 text-xs ${
              isUrgent
                ? 'bg-rose-50 border-rose-200 text-rose-950'
                : isImportant
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-sky-50 border-sky-200 text-sky-950'
            }`}
          >
            {isUrgent ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <Megaphone className={`w-4 h-4 shrink-0 mt-0.5 ${isImportant ? 'text-amber-600' : 'text-sky-600'}`} />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-sm">{ann.title}</span>
                {isUrgent && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold uppercase">
                    Penting
                  </span>
                )}
              </div>
              <p className="mt-1 whitespace-pre-line opacity-90 leading-relaxed">{ann.content}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
};
