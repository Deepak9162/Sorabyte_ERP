import React from 'react';

const SkelBlock = ({ className = '', style }) => (
  <div className={`lfes-sp-skel ${className}`.trim()} style={style} aria-hidden="true" />
);

const PageHeaderSkel = ({ withAction = false }) => (
  <div className="lfes-sp-page-hdr">
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
      <SkelBlock style={{ width: '180px', height: '28px', borderRadius: '10px' }} />
      <SkelBlock style={{ width: '240px', maxWidth: '80%', height: '14px', borderRadius: '8px' }} />
    </div>
    {withAction && (
      <SkelBlock style={{ width: '160px', height: '38px', borderRadius: '12px' }} />
    )}
  </div>
);

export const StudentExamCardSkeleton = () => (
  <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', flex: 1 }}>
        <SkelBlock style={{ width: '200px', maxWidth: '75%', height: '20px', borderRadius: '8px' }} />
        <SkelBlock style={{ width: '120px', height: '12px', borderRadius: '6px' }} />
      </div>
      <SkelBlock style={{ width: '76px', height: '36px', borderRadius: '12px' }} />
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
      <SkelBlock style={{ height: '58px', borderRadius: '12px' }} />
      <SkelBlock style={{ height: '58px', borderRadius: '12px' }} />
      <SkelBlock style={{ height: '58px', borderRadius: '12px' }} />
    </div>
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {[0, 1, 2, 3].map((i) => (
        <SkelBlock key={i} style={{ height: '34px', borderRadius: '10px' }} />
      ))}
    </div>
  </div>
);

export const StudentPageSkeleton = ({ page = 'Home' }) => {
  if (page === 'Attendance') {
    return (
      <div className="lfes-sp-skel-wrap" aria-busy="true" aria-label="Loading attendance">
        <PageHeaderSkel withAction />
        <div className="lfes-sp-columns lfes-sp-attendance-layout">
          <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <SkelBlock style={{ width: '36px', height: '36px', borderRadius: '10px' }} />
              <SkelBlock style={{ width: '140px', height: '20px', borderRadius: '8px' }} />
              <SkelBlock style={{ width: '36px', height: '36px', borderRadius: '10px' }} />
            </div>
            <div className="lfes-sp-skel-cal">
              {Array.from({ length: 35 }).map((_, i) => (
                <SkelBlock key={i} style={{ height: '42px', borderRadius: '10px' }} />
              ))}
            </div>
          </div>
          <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
            <SkelBlock style={{ width: '100%', height: '20px', borderRadius: '8px' }} />
            <SkelBlock style={{ width: '150px', height: '150px', borderRadius: '999px' }} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px', width: '100%' }}>
              <SkelBlock style={{ height: '44px', borderRadius: '12px' }} />
              <SkelBlock style={{ height: '44px', borderRadius: '12px' }} />
              <SkelBlock style={{ height: '44px', borderRadius: '12px' }} />
              <SkelBlock style={{ height: '44px', borderRadius: '12px' }} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'Fees') {
    return (
      <div className="lfes-sp-skel-wrap" aria-busy="true" aria-label="Loading fees">
        <PageHeaderSkel withAction />
        <div className="lfes-sp-stats-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <SkelBlock style={{ width: '90px', height: '12px', borderRadius: '6px' }} />
              <SkelBlock style={{ width: '130px', height: '28px', borderRadius: '10px' }} />
            </div>
          ))}
        </div>
        <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <SkelBlock style={{ width: '160px', height: '18px', borderRadius: '8px', marginBottom: '4px' }} />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <SkelBlock key={i} style={{ height: '40px', borderRadius: '10px' }} />
          ))}
        </div>
      </div>
    );
  }

  if (page === 'Homework') {
    return (
      <div className="lfes-sp-skel-wrap" aria-busy="true" aria-label="Loading homework">
        <PageHeaderSkel />
        <div style={{ display: 'flex', gap: '8px', overflow: 'hidden' }}>
          {[0, 1, 2, 3, 4].map((i) => (
            <SkelBlock key={i} style={{ width: '76px', height: '36px', borderRadius: '999px', flexShrink: 0 }} />
          ))}
        </div>
        <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="lfes-sp-skel-item">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px' }}>
                <SkelBlock style={{ width: '96px', height: '22px', borderRadius: '999px' }} />
                <SkelBlock style={{ width: '120px', height: '14px', borderRadius: '6px' }} />
              </div>
              <SkelBlock style={{ width: '65%', height: '18px', borderRadius: '8px' }} />
              <SkelBlock style={{ width: '92%', height: '13px', borderRadius: '6px' }} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'Notes') {
    return (
      <div className="lfes-sp-skel-wrap" aria-busy="true" aria-label="Loading notes">
        <PageHeaderSkel />
        <div className="lfes-sp-notes-grid">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="lfes-sp-card" style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <SkelBlock style={{ width: '44px', height: '44px', borderRadius: '14px', flexShrink: 0 }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '7px' }}>
                <SkelBlock style={{ width: '58%', height: '16px', borderRadius: '8px' }} />
                <SkelBlock style={{ width: '40%', height: '12px', borderRadius: '6px' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'Notices') {
    return (
      <div className="lfes-sp-skel-wrap" aria-busy="true" aria-label="Loading notices">
        <PageHeaderSkel />
        <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <SkelBlock style={{ width: '130px', height: '18px', borderRadius: '8px' }} />
            <SkelBlock style={{ width: '60px', height: '14px', borderRadius: '6px' }} />
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="lfes-sp-skel-item" style={{ flexDirection: 'row', alignItems: 'center', gap: '12px' }}>
              <SkelBlock style={{ width: '42px', height: '42px', borderRadius: '14px', flexShrink: 0 }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '7px' }}>
                <SkelBlock style={{ width: '48%', height: '15px', borderRadius: '6px' }} />
                <SkelBlock style={{ width: '88%', height: '12px', borderRadius: '6px' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (page === 'Results' || page === 'TestResults') {
    return (
      <div className="lfes-sp-skel-wrap" aria-busy="true" aria-label="Loading results">
        <PageHeaderSkel withAction />
        <StudentExamCardSkeleton />
      </div>
    );
  }

  if (page === 'IDCard') {
    return (
      <div className="lfes-sp-skel-wrap" aria-busy="true" aria-label="Loading ID card">
        <PageHeaderSkel withAction />
        <div className="lfes-sp-id-stage">
          <SkelBlock style={{ width: '100%', maxWidth: '340px', aspectRatio: '1.586 / 1', borderRadius: '18px' }} />
          <div className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <SkelBlock style={{ width: '160px', height: '18px', borderRadius: '8px' }} />
            <div className="lfes-sp-detail-grid">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <SkelBlock style={{ width: '72px', height: '10px', borderRadius: '4px' }} />
                  <SkelBlock style={{ width: '120px', height: '15px', borderRadius: '6px' }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (page === 'Profile') {
    return (
      <div className="lfes-sp-skel-wrap" aria-busy="true" aria-label="Loading profile">
        <PageHeaderSkel />
        <div className="lfes-sp-card lfes-sp-profile-banner" style={{ gap: '16px' }}>
          <SkelBlock style={{ width: '76px', height: '76px', borderRadius: '999px', flexShrink: 0 }} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <SkelBlock style={{ width: '180px', maxWidth: '80%', height: '22px', borderRadius: '8px' }} />
            <SkelBlock style={{ width: '220px', maxWidth: '90%', height: '14px', borderRadius: '6px' }} />
          </div>
        </div>
        <div className="lfes-sp-card">
          <div className="lfes-sp-detail-grid">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <SkelBlock style={{ width: '80px', height: '10px', borderRadius: '4px' }} />
                <SkelBlock style={{ width: '70%', height: '15px', borderRadius: '6px' }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Default: Home Dashboard
  return (
    <div className="lfes-sp-skel-wrap" aria-busy="true" aria-label="Loading dashboard">
      {/* Hero Banner Skeleton */}
      <div className="lfes-sp-hero" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <SkelBlock style={{ width: '160px', height: '26px', borderRadius: '999px' }} />
          <SkelBlock style={{ width: '126px', height: '26px', borderRadius: '999px' }} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
          <SkelBlock style={{ width: '64px', height: '64px', borderRadius: '999px', flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: '160px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <SkelBlock style={{ width: '210px', maxWidth: '85%', height: '26px', borderRadius: '10px' }} />
            <div style={{ display: 'flex', gap: '8px' }}>
              <SkelBlock style={{ width: '86px', height: '24px', borderRadius: '999px' }} />
              <SkelBlock style={{ width: '74px', height: '24px', borderRadius: '999px' }} />
            </div>
          </div>
          <SkelBlock style={{ width: '112px', height: '38px', borderRadius: '12px' }} />
        </div>
      </div>

      {/* 2x2 KPI Grid Skeleton */}
      <div className="lfes-sp-kpi-grid">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="lfes-sp-kpi-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <SkelBlock style={{ width: '40px', height: '40px', borderRadius: '12px' }} />
            <SkelBlock style={{ width: '74px', height: '11px', borderRadius: '5px' }} />
            <SkelBlock style={{ width: '108px', maxWidth: '85%', height: '22px', borderRadius: '8px' }} />
            <SkelBlock style={{ width: '92px', height: '11px', borderRadius: '5px' }} />
          </div>
        ))}
      </div>

      {/* Bottom Preview Cards (Homework + Notice) */}
      <div className="lfes-sp-columns lfes-sp-dashboard-bottom">
        {[0, 1].map((i) => (
          <div key={i} className="lfes-sp-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <SkelBlock style={{ width: '130px', height: '18px', borderRadius: '8px' }} />
              <SkelBlock style={{ width: '64px', height: '14px', borderRadius: '6px' }} />
            </div>
            <div className="lfes-sp-skel-item">
              <SkelBlock style={{ width: '88px', height: '20px', borderRadius: '999px' }} />
              <SkelBlock style={{ width: '72%', height: '16px', borderRadius: '7px' }} />
              <SkelBlock style={{ width: '90%', height: '12px', borderRadius: '6px' }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
