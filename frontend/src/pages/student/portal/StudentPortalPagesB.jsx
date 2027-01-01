import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowRight, Download, ExternalLink, FileText, Info, Printer } from 'lucide-react';
import api from '../../../services/api';
import { sanitizeDisplayHtml } from '../../../components/notes/noteConstants';
import { StudentIdCardCR80 } from '../../../components/id-cards/ApprovedIdCard';
import { SpAvatar, SpEmptyState, SpExamReportCard, SpIcon } from './StudentPortalShared';
import { StudentExamCardSkeleton } from './StudentPortalSkeleton';
import { buildSubjectTone, formatClassLabel, formatShortDate } from './studentPortalUtils';

/* Authenticated image loader for Student Portal published note images */
const StudentNoteImage = ({ url, alt }) => {
  const isRemoteHttps = /^https:\/\/res\.cloudinary\.com\//i.test(String(url || '').trim());
  const [blobUrl, setBlobUrl] = useState('');

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    if (!url || isRemoteHttps) return undefined;
    const pathOnly = url.replace(/^\/api/, '');
    api
      .get(pathOnly, { responseType: 'blob' })
      .then((res) => {
        if (!active) return;
        objectUrl = window.URL.createObjectURL(res.data);
        setBlobUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objectUrl) window.URL.revokeObjectURL(objectUrl);
    };
  }, [url, isRemoteHttps]);

  const finalSrc = isRemoteHttps ? url : blobUrl;
  if (!finalSrc) {
    return (
      <div
        className="lfes-sp-skel"
        style={{ width: '100%', height: '160px', borderRadius: '12px', marginTop: '8px' }}
        aria-label="Loading note image"
      />
    );
  }
  return (
    <img
      src={finalSrc}
      alt={alt || 'Note illustration'}
      style={{ maxWidth: '100%', borderRadius: '12px', border: '1px solid var(--sp-line)', marginTop: '8px' }}
    />
  );
};

/* ──────────────────────────────────────────────
   Page 06 — Notes (NO session selector! Live Teacher-published only)
   3-level drill-down: 2x2 Subject Grid -> Chapter List -> Note Reader
   ────────────────────────────────────────────── */
export const NotesPage = ({ subjects = [] }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedSubjectId = searchParams.get('subject') || null;
  const selectedChapterId = searchParams.get('chapter') || null;

  const setNotesLocation = (subjectId = null, chapterId = null) => {
    const next = { page: 'Notes' };
    if (subjectId) next.subject = subjectId;
    if (subjectId && chapterId) next.chapter = chapterId;
    setSearchParams(next, { replace: false });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) || null,
    [subjects, selectedSubjectId]
  );
  const activeChapter = useMemo(
    () => activeSubject?.chapters?.find((c) => c.id === selectedChapterId) || null,
    [activeSubject, selectedChapterId]
  );

  return (
    <>
      <div className="lfes-sp-page-hdr">
        <div>
          <h1>Notes</h1>
          <p>Subject-wise study notes synced from Teacher ERP</p>
        </div>
      </div>

      {subjects.length === 0 ? (
        <div className="lfes-sp-card">
          <SpEmptyState message="No notes published by teachers yet." icon="Notes" />
        </div>
      ) : !activeSubject ? (
        <div className="lfes-sp-notes-grid">
          {subjects.map((sub) => (
            <button
              key={sub.id}
              type="button"
              className="lfes-sp-notes-subject"
              onClick={() => setNotesLocation(sub.id, null)}
            >
              <div className={`lfes-sp-kpi-icon lfes-sp-tone-${buildSubjectTone(sub.name)}`}>
                <SpIcon name="Notes" size={20} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--sp-ink)' }}>
                  {sub.name}
                </div>
                <div className="lfes-sp-card-sub">
                  {sub.chapters.length} published chapter{sub.chapters.length === 1 ? '' : 's'}
                </div>
              </div>
              <ArrowRight size={16} color="var(--sp-muted)" />
            </button>
          ))}
        </div>
      ) : !activeChapter ? (
        <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700 }}>
            <button
              type="button"
              className="lfes-sp-link-btn"
              onClick={() => setNotesLocation(null, null)}
            >
              Notes
            </button>
            <span style={{ color: 'var(--sp-muted)' }}>/</span>
            <span style={{ color: 'var(--sp-ink)' }}>{activeSubject.name}</span>
          </div>

          {activeSubject.chapters.map((ch) => (
            <button
              key={ch.id}
              type="button"
              className="lfes-sp-notes-row"
              onClick={() => setNotesLocation(activeSubject.id, ch.id)}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                <div className="lfes-sp-kpi-icon lfes-sp-tone-indigo" style={{ width: '38px', height: '38px' }}>
                  <FileText size={18} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, color: 'var(--sp-ink)' }}>
                    {ch.chapterNumber ? `Ch. ${ch.chapterNumber} · ` : ''}
                    {ch.title}
                  </div>
                  <div className="lfes-sp-card-sub">
                    By {ch.teacherName} · {formatShortDate(ch.publishedAt)}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                <span className="lfes-sp-chip lfes-sp-tone-ok">Published</span>
                <ArrowRight size={15} color="var(--sp-muted)" />
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: 700, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="lfes-sp-link-btn"
              onClick={() => setNotesLocation(null, null)}
            >
              Notes
            </button>
            <span style={{ color: 'var(--sp-muted)' }}>/</span>
            <button
              type="button"
              className="lfes-sp-link-btn"
              onClick={() => setNotesLocation(activeSubject.id, null)}
            >
              {activeSubject.name}
            </button>
            <span style={{ color: 'var(--sp-muted)' }}>/</span>
            <span style={{ color: 'var(--sp-ink)' }}>{activeChapter.title}</span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: '10px',
              padding: '12px',
              borderRadius: '14px',
              background: 'var(--sp-bg-well)',
            }}
          >
            <div>
              <div className="lfes-sp-kpi-label">Subject</div>
              <strong style={{ color: 'var(--sp-ink)' }}>{activeSubject.name}</strong>
            </div>
            <div>
              <div className="lfes-sp-kpi-label">Teacher</div>
              <strong style={{ color: 'var(--sp-ink)' }}>{activeChapter.teacherName}</strong>
            </div>
            <div>
              <div className="lfes-sp-kpi-label">Published</div>
              <strong style={{ color: 'var(--sp-ink)' }}>{formatShortDate(activeChapter.publishedAt)}</strong>
            </div>
          </div>

          {activeChapter.description && (
            <p style={{ margin: 0, color: 'var(--sp-ink-secondary)', fontSize: '13.5px' }}>
              {activeChapter.description}
            </p>
          )}

          {Array.isArray(activeChapter.referenceLinks) && activeChapter.referenceLinks.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {activeChapter.referenceLinks.map((lnk, idx) => (
                <a
                  key={`${lnk.url}-${idx}`}
                  href={lnk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lfes-sp-btn lfes-sp-btn-primary"
                >
                  <ExternalLink size={14} /> {lnk.label || 'Open Study Link'}
                </a>
              ))}
            </div>
          )}

          {(activeChapter.blocks || []).length === 0 ? (
            <SpEmptyState message="No content blocks in this published chapter." icon="Notes" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {activeChapter.blocks.map((block, idx) => (
                <div
                  key={block.id || idx}
                  style={{
                    padding: '14px 16px',
                    borderRadius: '14px',
                    border: '1px solid var(--sp-line)',
                    background: 'var(--sp-bg-card-elevated)',
                  }}
                >
                  {block.title && (
                    <h3 style={{ margin: '0 0 8px', fontSize: '15px', fontWeight: 700, color: 'var(--sp-ink)' }}>
                      {block.title}
                    </h3>
                  )}
                  {block.content && (
                    <div
                      className="lfes-sp-notes-body"
                      dangerouslySetInnerHTML={{ __html: sanitizeDisplayHtml(block.content) }}
                    />
                  )}
                  {Array.isArray(block.items) && block.items.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
                      {block.items.map((it, i) => (
                        <div
                          key={i}
                          style={{
                            padding: '10px 12px',
                            borderRadius: '10px',
                            background: 'var(--sp-bg-well)',
                            fontSize: '13px',
                          }}
                        >
                          {it.question && <div style={{ fontWeight: 700, color: 'var(--sp-ink)' }}>Q{i + 1}. {it.question}</div>}
                          {it.statement && <div style={{ fontWeight: 700, color: 'var(--sp-ink)' }}>{i + 1}. {it.statement}</div>}
                          {it.answer && <div style={{ marginTop: '4px', color: 'var(--sp-ink-secondary)' }}>Ans: {it.answer}</div>}
                          {it.left && it.right && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px' }}>
                              <strong style={{ color: 'var(--sp-ink)' }}>{it.left}</strong>
                              <span style={{ color: 'var(--sp-ink-secondary)' }}>→ {it.right}</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {(block.images || []).map((img) => (
                    <StudentNoteImage key={img.id || img.url} url={img.url} alt={img.fileName} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
};

/* ──────────────────────────────────────────────
   Page 07 — Notices
   ────────────────────────────────────────────── */
export const NoticesPage = ({ profile, notices = [], onOpenModal }) => {
  const classLabel = formatClassLabel(profile?.className, profile?.section);

  return (
    <>
      <div className="lfes-sp-page-hdr">
        <div>
          <h1>Notices</h1>
          <p>School and {classLabel} updates</p>
        </div>
      </div>

      <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div className="lfes-sp-card-hdr" style={{ marginBottom: '4px' }}>
          <h2 className="lfes-sp-card-title">Latest notices</h2>
          <span className="lfes-sp-card-sub">{notices.length} active</span>
        </div>

        {notices.length === 0 ? (
          <SpEmptyState message="No school announcements are currently active." icon="Notices" />
        ) : (
          notices.map((n) => (
            <button
              key={n._id}
              type="button"
              className="lfes-sp-notice-row"
              onClick={() =>
                onOpenModal({
                  tag: 'School Notice',
                  title: n.title,
                  body: n.content,
                  meta: [
                    { label: 'Published by', value: n.publisher },
                    { label: 'Date', value: formatShortDate(n.createdAt) },
                  ],
                })
              }
            >
              <div className="lfes-sp-notice-icon">
                <SpIcon name="Notices" size={18} />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px', flexWrap: 'wrap' }}>
                  <span className="lfes-sp-chip lfes-sp-tone-purple">School notice</span>
                  <span className="lfes-sp-card-sub">{formatShortDate(n.createdAt)}</span>
                </div>
                <div style={{ fontWeight: 700, color: 'var(--sp-ink)', fontSize: '14px' }}>{n.title}</div>
                <div style={{ fontSize: '12.5px', color: 'var(--sp-muted)', marginTop: '2px' }}>{n.content}</div>
              </div>
            </button>
          ))
        )}
      </div>
    </>
  );
};

/* ──────────────────────────────────────────────
   Shared Exam Results Loader (Term Results & Monthly Test Results)
   ────────────────────────────────────────────── */
const ExamResultsSection = ({ mode, profile, publishedExams = [] }) => {
  const isTestMode = mode === 'test';
  const filteredExams = useMemo(
    () =>
      publishedExams.filter((ex) =>
        isTestMode ? ex.examType === 'MONTHLY' : ex.examType !== 'MONTHLY'
      ),
    [publishedExams, isTestMode]
  );

  const defaultSession = profile?.session || '';
  const sessions = useMemo(() => {
    const uniq = Array.from(new Set(filteredExams.map((e) => e.session).filter(Boolean)));
    if (uniq.length === 0 && defaultSession) uniq.push(defaultSession);
    return uniq.sort((a, b) => b.localeCompare(a));
  }, [filteredExams, defaultSession]);

  const [selectedSession, setSelectedSession] = useState(sessions[0] || '');
  const activeSession = selectedSession && sessions.includes(selectedSession) ? selectedSession : sessions[0] || '';
  const sessionExams = useMemo(
    () => filteredExams.filter((e) => e.session === activeSession),
    [filteredExams, activeSession]
  );

  const [reports, setReports] = useState({});

  useEffect(() => {
    let active = true;
    sessionExams.forEach((ex) => {
      if (reports[ex._id]) return;
      api
        .get(`/student/me/results/${ex._id}`)
        .then((res) => {
          if (!active) return;
          setReports((prev) => ({ ...prev, [ex._id]: res.data?.data || null }));
        })
        .catch(() => {
          if (!active) return;
          setReports((prev) => ({ ...prev, [ex._id]: null }));
        });
    });
    return () => {
      active = false;
    };
  }, [sessionExams, reports]);

  const handleDownloadPdf = async (exam) => {
    try {
      const res = await api.get(`/student/me/results/${exam._id}/pdf`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Marksheet_${String(exam.name || 'Result').replace(/\s+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      // silent
    }
  };

  return (
    <>
      <div className="lfes-sp-page-hdr">
        <div>
          <h1>{isTestMode ? 'Test Results' : 'My Results'}</h1>
          <p>
            {isTestMode
              ? `Published class & unit test results · Session ${activeSession || '—'}`
              : `Published results · Session ${activeSession || '—'}`}
          </p>
        </div>
        {sessions.length > 0 && (
          <div className="lfes-sp-select-group">
            <label htmlFor={`sp-${mode}-session`}>Session</label>
            <select
              id={`sp-${mode}-session`}
              className="lfes-sp-select"
              value={activeSession}
              onChange={(e) => setSelectedSession(e.target.value)}
            >
              {sessions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {sessionExams.length === 0 ? (
        <div className="lfes-sp-card">
          <SpEmptyState
            message={
              isTestMode
                ? `No test result currently published for Session ${activeSession || '—'}.`
                : `No result currently published for Session ${activeSession || '—'}.`
            }
            icon={isTestMode ? 'TestResults' : 'Results'}
          />
        </div>
      ) : (
        sessionExams.map((ex) => {
          const isLoaded = Object.prototype.hasOwnProperty.call(reports, ex._id);
          if (!isLoaded) {
            return <StudentExamCardSkeleton key={ex._id} />;
          }
          const rep = reports[ex._id];
          const rawMarks = rep?.subjectMarks || rep?.subjects || [];
          const rows = Array.isArray(rawMarks)
            ? rawMarks
                .filter((m) => m.isApplicable !== false && m.status !== 'N/A')
                .map((m) => ({
                  subject: m.subjectName || m.name || m.subject?.name || 'Subject',
                  maxMarks: m.maxMarks ?? 100,
                  passingMarks: m.passingMarks ?? 33,
                  obtained: m.marksObtained ?? m.obtained ?? 0,
                  isAbsent: Boolean(m.isAbsent),
                }))
            : [];
          if (!rep || rows.length === 0) return null;
          return (
            <SpExamReportCard
              key={ex._id}
              title={ex.name || `${ex.examType} Examination`}
              subtitle={ex.publishedAt ? formatShortDate(ex.publishedAt) : ''}
              rows={rows}
              pdfAction={
                <button
                  type="button"
                  className="lfes-sp-btn lfes-sp-no-print"
                  onClick={() => handleDownloadPdf(ex)}
                >
                  <Download size={14} /> PDF
                </button>
              }
            />
          );
        })
      )}
    </>
  );
};

export const ResultsPage = ({ profile, publishedExams }) => (
  <ExamResultsSection mode="term" profile={profile} publishedExams={publishedExams} />
);

export const TestResultsPage = ({ profile, publishedExams }) => (
  <ExamResultsSection mode="test" profile={profile} publishedExams={publishedExams} />
);

/* ──────────────────────────────────────────────
   Page 10 — Student ID Card (Reuses Exact Approved Admin StudentIdCardCR80 Artwork!)
   ────────────────────────────────────────────── */
export const IdCardPage = ({ profile, idCard, institute }) => {
  const classLabel = formatClassLabel(profile?.className, profile?.section);
  const rawClassName = String(profile?.className || '').trim();
  const rawSection = String(profile?.section || '').trim();
  const classAlreadyHasSection =
    rawSection && new RegExp(`[-\\s]${rawSection.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i').test(rawClassName);
  const photo = profile?.studentPhoto || profile?.photoUrl || '';

  return (
    <>
      <div className="lfes-sp-page-hdr">
        <div>
          <h1>Student ID Card</h1>
          <p>Official identity card from ERP record · Session {profile?.session || '—'}</p>
        </div>
        <button type="button" className="lfes-sp-btn lfes-sp-no-print" onClick={() => window.print()}>
          <Printer size={15} /> Print
        </button>
      </div>

      <div className="lfes-sp-id-stage">
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            padding: '12px',
            borderRadius: '18px',
            background: 'var(--sp-bg-card)',
            border: '1px solid var(--sp-line)',
            boxShadow: 'var(--sp-shadow-card)',
          }}
        >
          <StudentIdCardCR80
            id="student-portal-official-id-card"
            name={profile?.fullName || 'Student'}
            className={rawClassName}
            section={classAlreadyHasSection ? '' : rawSection}
            studentId={profile?.studentId || ''}
            rollNumber={profile?.rollNumber || ''}
            fatherName={profile?.fatherName || ''}
            dob={profile?.dob || null}
            bloodGroup={profile?.bloodGroup || ''}
            phone={profile?.emergencyContact || profile?.phone || ''}
            address={profile?.address || ''}
            schoolName={institute?.schoolName || undefined}
            city={institute?.city || undefined}
            pincode={institute?.pincode || undefined}
            photo={photo}
            qrDataUrl={idCard?.qrDataUrl || ''}
            width={308}
          />
        </div>

        <div className="lfes-sp-card">
          <div className="lfes-sp-card-hdr">
            <h2 className="lfes-sp-card-title">Verified ID Record</h2>
            <span className={`lfes-sp-chip ${idCard?.status === 'active' ? 'lfes-sp-tone-ok' : 'lfes-sp-tone-neutral'}`}>
              {idCard?.status === 'active' ? 'Active Card' : 'ERP Record'}
            </span>
          </div>
          <div className="lfes-sp-detail-grid">
            {[
              ['Student Name', profile?.fullName],
              ['Class & Section', classLabel],
              ['Roll Number', profile?.rollNumber],
              ['Student ID', profile?.studentId],
              ['Date of Birth', formatShortDate(profile?.dob)],
              ['Blood Group', profile?.bloodGroup && profile.bloodGroup !== 'Unknown' ? profile.bloodGroup : '—'],
              ["Father's Name", profile?.fatherName],
              ["Mother's Name", profile?.motherName],
              ['Contact', profile?.emergencyContact || profile?.phone],
              ['Address', profile?.address],
              ...(idCard?.cardNumber ? [['Card Number', idCard.cardNumber]] : []),
            ].map(([label, val]) => (
              <div key={label} className="lfes-sp-detail-item">
                <span>{label}</span>
                <strong>{val || '—'}</strong>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="lfes-sp-content-note lfes-sp-no-print">
        <Info size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
        <span>
          This is your exact official school ID card synced from the ERP. For photo or detail corrections, please contact the school office.
        </span>
      </div>
    </>
  );
};

/* ──────────────────────────────────────────────
   Page 11 — My Profile (Compact side-by-side header, zero duplicate chips)
   ────────────────────────────────────────────── */
export const ProfilePage = ({ profile }) => {
  const classLabel = formatClassLabel(profile?.className, profile?.section);
  const photo = profile?.studentPhoto || profile?.photoUrl || '';

  const groups = [
    {
      title: 'Personal information',
      fields: [
        ['Full name', profile?.fullName],
        ['Date of birth', formatShortDate(profile?.dob)],
        ['Gender', profile?.gender],
        ['Blood group', profile?.bloodGroup],
      ],
    },
    {
      title: 'Academic information',
      fields: [
        ['Student ID', profile?.studentId],
        ['Admission number', profile?.admissionNumber],
        ['Admission date', formatShortDate(profile?.admissionDate)],
        ['Previous school', profile?.previousSchool],
      ],
    },
    {
      title: "Father's details",
      fields: [['Name', profile?.fatherName]],
    },
    {
      title: "Mother's details",
      fields: [['Name', profile?.motherName]],
    },
    {
      title: 'Contact information',
      fields: [
        ['Mobile', profile?.phone],
        ['Email', profile?.email],
        ['Emergency contact', profile?.emergencyContact],
        ['Address', profile?.address],
      ],
    },
  ];

  return (
    <>
      <div className="lfes-sp-profile-banner">
        <SpAvatar src={photo} name={profile?.fullName} className="lfes-sp-profile-avatar" />
        <div className="lfes-sp-profile-copy">
          <small>MY PROFILE</small>
          <h1>{profile?.fullName || 'Student'}</h1>
          <div className="lfes-sp-profile-chips">
            <span className="lfes-sp-chip">{classLabel}</span>
            <span className="lfes-sp-chip">Roll No. {profile?.rollNumber || '—'}</span>
            <span className="lfes-sp-chip">{profile?.studentId || '—'}</span>
            <span className="lfes-sp-chip">Session {profile?.session || '—'}</span>
          </div>
        </div>
      </div>

      <div className="lfes-sp-columns">
        {groups.map((g) => (
          <div key={g.title} className="lfes-sp-card">
            <h2 className="lfes-sp-card-title" style={{ marginBottom: '12px' }}>
              {g.title}
            </h2>
            <div className="lfes-sp-detail-grid">
              {g.fields.map(([label, val]) => (
                <div key={label} className="lfes-sp-detail-item">
                  <span>{label}</span>
                  <strong>{val || '—'}</strong>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="lfes-sp-content-note">
        <Info size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
        <span>To correct a detail, please contact the school office.</span>
      </div>
    </>
  );
};
