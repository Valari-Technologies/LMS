import { useState, useEffect, useMemo } from 'react';
import {
  getAdminEnrollments,
  getEnrollmentStats,
  getCategories,
  assignEnrollmentBatch,
  removeStudentEnrollment,
  rejoinStudentEnrollment,
  getEnrollmentPaymentHistory
} from '../../api/admin';
import { getCourseBatches } from '../../api/batches';
import { PLAN_DEFINITIONS } from '../../utils/courseSellingPlans';

const formatCurrencyAmount = (amount, currency = 'INR') => {
  const num = Number(amount || 0);
  const symbol = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '₹';
  return `${symbol}${Number.isInteger(num) ? num.toLocaleString() : num.toFixed(2)}`;
};

const getPlanLabel = (planType, full = false) => {
  if (!planType) return null;
  const def = PLAN_DEFINITIONS.find(d => d.id === planType);
  if (def) return full ? def.name : (def.shortName || def.name);
  return planType;
};

export default function AdminEnrollmentsPage() {
  const [enrollments, setEnrollments] = useState([]);
  const [stats, setStats] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);

  // shared filter state
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [activeTab, setActiveTab] = useState('ALL'); // 'ALL' | 'ACTIVE' | 'REMOVED' | 'STATS'
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Modal / action state
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [selectedEnrollment, setSelectedEnrollment] = useState(null);
  const [availableBatches, setAvailableBatches] = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [submittingBatch, setSubmittingBatch] = useState(false);
  const [batchError, setBatchError] = useState('');

  const [confirmRemoveModal, setConfirmRemoveModal] = useState(null);
  const [submittingRemove, setSubmittingRemove] = useState(false);

  const [confirmRejoinModal, setConfirmRejoinModal] = useState(null);
  const [rejoinBatchId, setRejoinBatchId] = useState('');
  const [submittingRejoin, setSubmittingRejoin] = useState(false);

  const [paymentModalEnrollment, setPaymentModalEnrollment] = useState(null);
  const [modalPayments, setModalPayments] = useState([]);
  const [loadingPayments, setLoadingPayments] = useState(false);

  const [toastMsg, setToastMsg] = useState('');

  function showToast(msg) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 1000);
  }

  // Load categories once
  useEffect(() => {
    getCategories().then(setCategories).catch(console.error);
  }, []);

  // Reload data when filters change
  useEffect(() => {
    if (activeTab === 'STATS') {
      loadStats();
    } else {
      loadEnrollments();
    }
  }, [search, categoryId, activeTab, page]);

  async function loadEnrollments() {
    setLoading(true);
    try {
      const status = activeTab === 'ALL' ? '' : activeTab;
      const res = await getAdminEnrollments({
        search,
        status,
        categoryId: categoryId || null,
        page,
        size: 15,
      });
      setEnrollments(res?.content || []);
      setTotalPages(res?.totalPages || 1);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  async function loadStats() {
    setLoading(true);
    try {
      const data = await getEnrollmentStats();
      setStats(data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  // Client-side filter for stats tab (category + search)
  const filteredStats = useMemo(() => {
    const selectedCat = categories.find((c) => String(c.id) === String(categoryId));
    return stats.filter((s) => {
      const matchCat = !categoryId || s.categoryName === selectedCat?.name;
      const q = search.toLowerCase();
      const matchSearch =
        !q ||
        s.courseName.toLowerCase().includes(q) ||
        s.categoryName.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [stats, categoryId, search, categories]);

  const tabs = [
    { key: 'ALL',     label: 'All Registrations' },
    { key: 'ACTIVE',  label: 'Active' },
    { key: 'REMOVED', label: 'Removed' },
    { key: 'STATS',   label: 'Total Enrollments' },
  ];

  function handleTabChange(key) {
    setActiveTab(key);
    setPage(0);
  }

  async function handleOpenPaymentModal(enrollment) {
    setPaymentModalEnrollment(enrollment);
    const cached = Array.isArray(enrollment.payments) ? enrollment.payments : [];
    setModalPayments(cached);
    setLoadingPayments(true);
    try {
      const fresh = await getEnrollmentPaymentHistory(enrollment.id);
      if (Array.isArray(fresh) && fresh.length > 0) {
        setModalPayments(fresh);
      }
    } catch (err) {
      console.warn('Could not refresh enrollment payment history:', err);
    } finally {
      setLoadingPayments(false);
    }
  }

  async function handleOpenBatchModal(e) {
    setSelectedEnrollment(e);
    setSelectedBatchId(e.batchId ? String(e.batchId) : '');
    setBatchModalOpen(true);
    setLoadingBatches(true);
    setBatchError('');
    try {
      const list = await getCourseBatches(e.courseId);
      setAvailableBatches(list || []);
    } catch (err) {
      console.error('Failed to load course batches', err);
      setBatchError('Failed to load batches for this course');
    } finally {
      setLoadingBatches(false);
    }
  }

  async function handleSaveBatch() {
    if (!selectedEnrollment) return;
    setSubmittingBatch(true);
    setBatchError('');
    try {
      const bId = selectedBatchId ? Number(selectedBatchId) : null;
      await assignEnrollmentBatch(selectedEnrollment.id, bId);
      setBatchModalOpen(false);
      showToast('Batch allocated successfully!');
      loadEnrollments();
    } catch (err) {
      console.error(err);
      setBatchError(err?.response?.data?.message || 'Failed to update batch assignment');
    } finally {
      setSubmittingBatch(false);
    }
  }

  function handleOpenRemoveModal(e) {
    setConfirmRemoveModal(e);
  }

  async function handleConfirmRemove() {
    if (!confirmRemoveModal) return;
    setSubmittingRemove(true);
    try {
      await removeStudentEnrollment(confirmRemoveModal.id);
      setConfirmRemoveModal(null);
      showToast('Student removed from course');
      loadEnrollments();
    } catch (err) {
      console.error(err);
      alert(err?.response?.data?.message || 'Failed to remove student from course');
    } finally {
      setSubmittingRemove(false);
    }
  }

  async function handleOpenRejoinModal(e) {
    setConfirmRejoinModal(e);
    setRejoinBatchId(e.batchId ? String(e.batchId) : '');
    setLoadingBatches(true);
    try {
      const list = await getCourseBatches(e.courseId);
      setAvailableBatches(list || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingBatches(false);
    }
  }

  async function handleConfirmRejoin() {
    if (!confirmRejoinModal) return;
    setSubmittingRejoin(true);
    try {
      const bId = rejoinBatchId ? Number(rejoinBatchId) : null;
      await rejoinStudentEnrollment(confirmRejoinModal.id, bId);
      setConfirmRejoinModal(null);
      showToast('Student re-enrolled / reallocated successfully');
      loadEnrollments();
    } catch (err) {
      console.error(err);
      alert(err?.response?.data?.message || 'Failed to rejoin student');
    } finally {
      setSubmittingRejoin(false);
    }
  }

  return (
    <div className="page">
      {/* Toast Notification */}
      {toastMsg && (
        <div style={{
          position: 'fixed',
          top: '20px',
          right: '20px',
          zIndex: 9999,
          background: '#10b981',
          color: '#ffffff',
          padding: '12px 20px',
          borderRadius: '8px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontSize: '0.9rem',
          fontWeight: 600
        }}>
          <i className="fa-solid fa-circle-check"></i>
          {toastMsg}
        </div>
      )}

      <div className="page-header">
        <div className="page-title-wrap">
          <h1 className="page-title">Platform Enrollments</h1>
          <p className="page-subtitle">
            Complete registration history across all organization courses.
          </p>
        </div>
      </div>

      <div className="table-card">
        {/* ── Single-row toolbar ──────────────────────────────────────── */}
        <div className="table-toolbar" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'nowrap' }}>
          {/* Tab pills — left side */}
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => handleTabChange(t.key)}
              className={`btn btn-sm ${activeTab === t.key ? 'btn-primary' : 'btn-secondary'}`}
              style={{ whiteSpace: 'nowrap' }}
            >
              {t.label}
            </button>
          ))}

          {/* Spacer */}
          <div style={{ flex: 1 }} />

          {/* Category dropdown — always visible */}
          <select
            className="form-control"
            style={{ minWidth: '160px', maxWidth: '200px', fontSize: '0.875rem' }}
            value={categoryId}
            onChange={(e) => { setCategoryId(e.target.value); setPage(0); }}
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          {/* Search box — always visible */}
          <div className="table-search" style={{ minWidth: '200px' }}>
            <input
              type="search"
              className="form-control"
              placeholder={activeTab === 'STATS' ? 'Search course or category…' : 'Search student or course…'}
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            />
          </div>
        </div>

        {/* ── Total Enrollments (Stats) table ─────────────────────────── */}
        {activeTab === 'STATS' ? (
          <div className="table-responsive">
            <table className="modern-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Course</th>
                  <th>Total Enrollments</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan="3" className="table-empty">Loading enrollment stats…</td>
                  </tr>
                ) : filteredStats.length === 0 ? (
                  <tr>
                    <td colSpan="3" className="table-empty">No enrollment data found.</td>
                  </tr>
                ) : (
                  filteredStats.map((s) => (
                    <tr key={s.courseId}>
                      <td>
                        <span style={{ fontWeight: '600', color: 'var(--text-primary)' }}>
                          {s.categoryName}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{s.courseName}</div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Course ID: #{s.courseId}</div>
                      </td>
                      <td>
                        <span style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', fontWeight: '600' }}>
                          {s.totalEnrollments.toLocaleString()}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* ── All / Active / Removed list table ───────────────────────── */
          <>
            <div className="table-responsive">
              <table className="modern-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Enrolled Course</th>
                    <th>Batch</th>
                    <th>Plan / Fee</th>
                    <th>Enrolled At</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan="7" className="table-empty">Loading enrollment records…</td>
                    </tr>
                  ) : enrollments.length === 0 ? (
                    <tr>
                      <td colSpan="7" className="table-empty">No enrollment records found.</td>
                    </tr>
                  ) : (
                    enrollments.map((e) => {
                      const initials = e.studentName
                        ? e.studentName.split(' ').map((n) => n[0]).join('').substring(0, 2).toUpperCase()
                        : 'S';
                      const isRemoved = e.status === 'removed';
                      const batchDisplayName = e.batchName || e.batch_name || (typeof e.batch === 'object' ? e.batch?.name : null);
                      return (
                        <tr
                          key={e.id}
                          onClick={() => handleOpenPaymentModal(e)}
                          style={{ cursor: 'pointer' }}
                          title="Click row to view payment history and plan upgrade details"
                        >
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                              <div className="avatar-circle" style={{ width: '34px', height: '34px', fontSize: '0.82rem' }}>
                                {initials}
                              </div>
                              <div>
                                <div style={{ fontWeight: '700', color: 'var(--text-primary)' }}>{e.studentName}</div>
                                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{e.studentEmail}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div style={{ fontWeight: '600', color: 'var(--text-primary)' }}>{e.courseName}</div>
                            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Course ID: #{e.courseId}</div>
                          </td>
                          <td>
                            {String(e.courseType || '').toLowerCase() === 'video' ? (
                              <span style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                padding: '4px 10px',
                                borderRadius: '6px',
                                background: '#f8fafc',
                                color: '#64748b',
                                border: '1px solid #e2e8f0'
                              }}>
                                <i className="fa-solid fa-circle-play" style={{ fontSize: '0.75rem', color: '#94a3b8' }}></i>
                                Video Course (No Batch)
                              </span>
                            ) : batchDisplayName ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  fontSize: '0.8rem',
                                  fontWeight: 600,
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  background: '#f3f4f6',
                                  color: '#374151',
                                  border: '1px solid #e5e7eb'
                                }}>
                                  <i className="fa-solid fa-users-rectangle" style={{ fontSize: '0.75rem', color: '#6b7280' }}></i>
                                  {batchDisplayName}
                                </span>
                                {!isRemoved && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    style={{ padding: '2px 6px', color: '#6b7280' }}
                                    title="Change Batch"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      handleOpenBatchModal(e);
                                    }}
                                  >
                                    <i className="fa-solid fa-pen-to-square" style={{ fontSize: '0.78rem' }}></i>
                                  </button>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={isRemoved}
                                style={{
                                  fontSize: '0.78rem',
                                  padding: '4px 10px',
                                  borderRadius: '6px',
                                  background: isRemoved ? '#f3f4f6' : '#eff6ff',
                                  color: isRemoved ? '#9ca3af' : '#2563eb',
                                  border: isRemoved ? '1px solid #e5e7eb' : '1px solid #bfdbfe',
                                  fontWeight: 600,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  cursor: isRemoved ? 'not-allowed' : 'pointer'
                                }}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  if (!isRemoved) handleOpenBatchModal(e);
                                }}
                              >
                                <i className="fa-solid fa-plus"></i> Add to Batch
                              </button>
                            )}
                          </td>
                          <td>
                            {(() => {
                              const paymentsList = Array.isArray(e.payments) ? e.payments : [];
                              const successPayments = paymentsList.filter(p => !p.status || p.status === 'SUCCESS');
                              const planLabel = getPlanLabel(e.planType);
                              const paymentsSum = successPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
                              const effectiveAmount = Math.max(Number(e.amountPaid || 0), paymentsSum);
                              const isPaid = e.pricingType === 'subscription' || e.pricingType === 'paid' || effectiveAmount > 0 || successPayments.length > 0;
                              const isUpgraded = successPayments.length > 1 || paymentsList.some(p => (p.paymentDetails || '').includes('Upgrade:'));
                              return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                    <span style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '5px',
                                      fontSize: '0.8rem',
                                      fontWeight: 700,
                                      padding: '3px 8px',
                                      borderRadius: '6px',
                                      background: isPaid ? '#eef2ff' : '#ecfdf5',
                                      color: isPaid ? '#4f46e5' : '#059669',
                                      border: isPaid ? '1px solid #c7d2fe' : '1px solid #a7f3d0',
                                      width: 'fit-content'
                                    }}>
                                      <i className={`fa-solid ${isPaid ? 'fa-gem' : 'fa-gift'}`} style={{ fontSize: '0.72rem' }}></i>
                                      {isPaid ? `Paid • ${formatCurrencyAmount(effectiveAmount)}` : 'Free'}
                                    </span>
                                    {isUpgraded && (
                                      <span style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        fontSize: '0.68rem',
                                        fontWeight: 800,
                                        padding: '2px 7px',
                                        borderRadius: '9999px',
                                        background: 'rgba(16, 185, 129, 0.12)',
                                        color: '#059669',
                                        border: '1px solid rgba(16, 185, 129, 0.28)',
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.03em'
                                      }}>
                                        <i className="fa-solid fa-arrow-up-right-dots" style={{ fontSize: '0.64rem' }}></i>
                                        Upgraded ({successPayments.length})
                                      </span>
                                    )}
                                  </div>
                                  {planLabel && (
                                    <span style={{
                                      fontSize: '0.73rem',
                                      color: 'var(--text-secondary)',
                                      fontWeight: 600,
                                      paddingLeft: '2px'
                                    }}>
                                      <i className="fa-solid fa-layer-group" style={{ fontSize: '0.65rem', marginRight: '4px' }}></i>
                                      {planLabel}
                                    </span>
                                  )}
                                  {isUpgraded && successPayments.length > 1 && (
                                    <span style={{
                                      fontSize: '0.7rem',
                                      color: '#4f46e5',
                                      fontWeight: 600,
                                      paddingLeft: '2px'
                                    }}>
                                      {successPayments.map((p, idx) => {
                                        const tierShort = getPlanLabel(p.planType) || (idx === 0 ? 'Initial' : 'Upgrade');
                                        return `${tierShort} (${formatCurrencyAmount(p.amount, p.currency)})`;
                                      }).join(' + ')}
                                    </span>
                                  )}
                                  {isPaid && (
                                    <span style={{ fontSize: '0.69rem', color: 'var(--text-muted)', paddingLeft: '2px' }}>
                                      <i className="fa-solid fa-receipt" style={{ marginRight: '4px', fontSize: '0.64rem' }}></i>
                                      Click for payment history
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td>
                            <span style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                              {new Date(e.enrolledAt).toLocaleDateString()}
                            </span>
                          </td>
                          <td>
                            <span className={`status-badge ${e.status}`}>
                              {e.status}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            {isRemoved ? (
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{
                                  fontSize: '0.78rem',
                                  padding: '5px 12px',
                                  borderRadius: '6px',
                                  background: '#f0fdf4',
                                  color: '#16a34a',
                                  border: '1px solid #bbf7d0',
                                  fontWeight: 600,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  cursor: 'pointer'
                                }}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  handleOpenRejoinModal(e);
                                }}
                              >
                                <i className="fa-solid fa-rotate-left"></i> Rejoin
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{
                                  fontSize: '0.78rem',
                                  padding: '5px 12px',
                                  borderRadius: '6px',
                                  background: '#fef2f2',
                                  color: '#dc2626',
                                  border: '1px solid #fecaca',
                                  fontWeight: 600,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  cursor: 'pointer'
                                }}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  handleOpenRemoveModal(e);
                                }}
                              >
                                <i className="fa-solid fa-user-minus"></i> Remove
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 20px',
                borderTop: '1px solid var(--border-subtle)',
                background: 'var(--bg-card)',
              }}>
                <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  Page {page + 1} of {totalPages}
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={page <= 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={page >= totalPages - 1}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Add / Edit Batch Modal ────────────────────────────────────── */}
      {batchModalOpen && selectedEnrollment && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-card, #ffffff)',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '500px',
            padding: '24px',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04)'
          }}>
            <h3 style={{ margin: '0 0 6px 0', fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {selectedEnrollment.batchName ? 'Change Student Batch' : 'Add Student to Batch'}
            </h3>
            <p style={{ margin: '0 0 16px 0', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Assign <strong>{selectedEnrollment.studentName}</strong> to a batch for course <em>{selectedEnrollment.courseName}</em>.
            </p>

            {batchError && (
              <div style={{
                background: '#fef2f2',
                color: '#dc2626',
                border: '1px solid #fecaca',
                borderRadius: '6px',
                padding: '8px 12px',
                fontSize: '0.85rem',
                marginBottom: '14px'
              }}>
                {batchError}
              </div>
            )}

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                Select Batch
              </label>
              {loadingBatches ? (
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', padding: '10px 0' }}>Loading course batches…</div>
              ) : availableBatches.length === 0 ? (
                <div style={{ fontSize: '0.85rem', color: '#dc2626', padding: '10px 0' }}>
                  No active batches found for this course. You can create batches under the Batches menu.
                </div>
              ) : (
                <select
                  className="form-control"
                  style={{ width: '100%', fontSize: '0.9rem', padding: '8px 12px' }}
                  value={selectedBatchId}
                  onChange={(e) => setSelectedBatchId(e.target.value)}
                >
                  <option value="">-- No Batch (Unassigned) --</option>
                  {availableBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code || 'NO-CODE'}) - {b.enrolledCount || 0}/{b.capacity} seats ({b.status})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={submittingBatch}
                onClick={() => setBatchModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submittingBatch || loadingBatches}
                onClick={handleSaveBatch}
              >
                {submittingBatch ? 'Saving…' : 'Save Batch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirm Remove Modal ──────────────────────────────────────── */}
      {confirmRemoveModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-card, #ffffff)',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '480px',
            padding: '24px',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                background: '#fef2f2',
                color: '#dc2626',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.2rem',
                flexShrink: 0
              }}>
                <i className="fa-solid fa-triangle-exclamation"></i>
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Remove Student from Course?
                </h3>
              </div>
            </div>

            <p style={{ margin: '0 0 20px 0', fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Are you sure you want to remove <strong>{confirmRemoveModal.studentName}</strong> from <strong>{confirmRemoveModal.courseName}</strong>?
              <br /><br />
              The student's status will be updated to <code>REMOVED</code> and they can be viewed under the <strong>Removed</strong> filter tab.
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={submittingRemove}
                onClick={() => setConfirmRemoveModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                style={{ background: '#dc2626', borderColor: '#dc2626', color: '#fff' }}
                disabled={submittingRemove}
                onClick={handleConfirmRemove}
              >
                {submittingRemove ? 'Removing…' : 'Remove Student'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirm Rejoin / Reallocate Modal ──────────────────────────── */}
      {confirmRejoinModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '20px'
        }}>
          <div style={{
            background: 'var(--bg-card, #ffffff)',
            borderRadius: '12px',
            width: '100%',
            maxWidth: '500px',
            padding: '24px',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                background: '#f0fdf4',
                color: '#16a34a',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.2rem',
                flexShrink: 0
              }}>
                <i className="fa-solid fa-rotate-left"></i>
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Rejoin / Reallocate Student
                </h3>
              </div>
            </div>

            <p style={{ margin: '0 0 16px 0', fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Re-enroll <strong>{confirmRejoinModal.studentName}</strong> back into <strong>{confirmRejoinModal.courseName}</strong>.
            </p>

            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                Reallocate Batch (Optional)
              </label>
              {loadingBatches ? (
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>Loading batches…</div>
              ) : availableBatches.length === 0 ? (
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>No batches available for this course.</div>
              ) : (
                <select
                  className="form-control"
                  style={{ width: '100%', fontSize: '0.9rem', padding: '8px 12px' }}
                  value={rejoinBatchId}
                  onChange={(e) => setRejoinBatchId(e.target.value)}
                >
                  <option value="">-- Keep Current / No Batch --</option>
                  {availableBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code || 'NO-CODE'}) - {b.enrolledCount || 0}/{b.capacity} seats
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={submittingRejoin}
                onClick={() => setConfirmRejoinModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-success"
                style={{ background: '#16a34a', borderColor: '#16a34a', color: '#fff' }}
                disabled={submittingRejoin}
                onClick={handleConfirmRejoin}
              >
                {submittingRejoin ? 'Rejoining…' : 'Confirm Rejoin'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Payment History & Plan Upgrade Details Modal ───────────────── */}
      {paymentModalEnrollment && (() => {
        const successList = modalPayments.filter(p => !p.status || p.status === 'SUCCESS');
        const totalPaidFromHistory = successList.reduce((acc, p) => acc + Number(p.amount || 0), 0);
        const totalPaid = Math.max(Number(paymentModalEnrollment.amountPaid || 0), totalPaidFromHistory);
        const isUpgraded = successList.length > 1 || modalPayments.some(p => (p.paymentDetails || '').includes('Upgrade:'));
        const activePlanFull = getPlanLabel(paymentModalEnrollment.planType, true) || 'Full Access';
        const initials = paymentModalEnrollment.studentName
          ? paymentModalEnrollment.studentName.split(' ').map((n) => n[0]).join('').substring(0, 2).toUpperCase()
          : 'S';

        return (
          <div
            onClick={() => setPaymentModalEnrollment(null)}
            style={{
              position: 'fixed',
              top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.55)',
              backdropFilter: 'blur(3px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
              padding: '20px'
            }}
          >
            <div
              onClick={(ev) => ev.stopPropagation()}
              style={{
                background: 'var(--bg-card, #ffffff)',
                borderRadius: '16px',
                width: '100%',
                maxWidth: '680px',
                maxHeight: '90vh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                boxShadow: '0 24px 48px -12px rgba(15, 23, 42, 0.25)',
                border: '1px solid var(--border-subtle, #e2e8f0)'
              }}
            >
              {/* Modal Header */}
              <div style={{
                padding: '18px 24px',
                borderBottom: '1px solid var(--border-subtle, #e2e8f0)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '14px',
                background: 'var(--bg-surface, #f8fafc)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                  <div className="avatar-circle" style={{ width: '40px', height: '40px', fontSize: '0.9rem', flexShrink: 0 }}>
                    {initials}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span>{paymentModalEnrollment.studentName}</span>
                      <span className={`status-badge ${paymentModalEnrollment.status}`} style={{ fontSize: '0.7rem' }}>
                        {paymentModalEnrollment.status}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      {paymentModalEnrollment.studentEmail} • {paymentModalEnrollment.courseName}
                      {paymentModalEnrollment.batchName ? ` (${paymentModalEnrollment.batchName})` : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPaymentModalEnrollment(null)}
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--border-subtle, #cbd5e1)',
                    borderRadius: '8px',
                    width: '32px',
                    height: '32px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    flexShrink: 0
                  }}
                  aria-label="Close modal"
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>

              {/* Modal Body */}
              <div style={{ padding: '20px 24px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {/* Summary Strip */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
                  gap: '12px'
                }}>
                  <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Current Access Plan
                    </div>
                    <div style={{ fontSize: '0.96rem', fontWeight: 800, color: '#0f172a', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span>{activePlanFull}</span>
                      {isUpgraded && (
                        <span style={{ fontSize: '0.66rem', padding: '2px 7px', borderRadius: '9999px', background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0' }}>
                          UNLOCKED
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#eef2ff', border: '1px solid #c7d2fe' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#4f46e5', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Total Paid
                    </div>
                    <div style={{ fontSize: '1.15rem', fontWeight: 900, color: '#312e81', marginTop: '2px' }}>
                      {totalPaid > 0 ? formatCurrencyAmount(totalPaid) : 'Free'}
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#4f46e5', marginLeft: '6px' }}>
                        ({successList.length || (totalPaid > 0 ? 1 : 0)} payment{(successList.length || 1) > 1 ? 's' : ''})
                      </span>
                    </div>
                  </div>

                  <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Enrolled At
                    </div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#0f172a', marginTop: '4px' }}>
                      {new Date(paymentModalEnrollment.enrolledAt).toLocaleString()}
                    </div>
                  </div>
                </div>

                {/* Upgrade Journey Banner when 2+ payments */}
                {isUpgraded && successList.length > 1 && (
                  <div style={{
                    padding: '14px 16px',
                    borderRadius: '12px',
                    background: 'linear-gradient(135deg, rgba(79, 70, 229, 0.08) 0%, rgba(16, 185, 129, 0.08) 100%)',
                    border: '1px solid rgba(79, 70, 229, 0.22)'
                  }}>
                    <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#3730a3', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <i className="fa-solid fa-crown" style={{ color: '#4f46e5' }}></i>
                      Plan Upgrade Breakdown
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.84rem', fontWeight: 700, color: '#1e293b' }}>
                      {successList.map((p, idx) => (
                        <span key={p.id || idx} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          {idx > 0 && <i className="fa-solid fa-plus" style={{ fontSize: '0.72rem', color: '#4f46e5' }}></i>}
                          <span style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '8px', padding: '4px 10px' }}>
                            {getPlanLabel(p.planType, true) || (idx === 0 ? 'Initial Plan' : 'Upgrade Plan')} • {formatCurrencyAmount(p.amount, p.currency)}
                          </span>
                        </span>
                      ))}
                      <i className="fa-solid fa-arrow-right" style={{ fontSize: '0.78rem', color: '#059669' }}></i>
                      <span style={{ background: '#059669', color: '#ffffff', borderRadius: '8px', padding: '4px 10px' }}>
                        Unlocked: {activePlanFull}
                      </span>
                    </div>
                  </div>
                )}

                {/* Payment Transactions Timeline */}
                <div>
                  <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>Payment History</span>
                    {loadingPayments && (
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                        Refreshing…
                      </span>
                    )}
                  </div>

                  {modalPayments.length === 0 ? (
                    <div style={{ padding: '18px', borderRadius: '10px', background: '#f8fafc', border: '1px dashed #cbd5e1', textAlign: 'center', fontSize: '0.85rem', color: '#64748b' }}>
                      {totalPaid > 0
                        ? `Recorded total payment: ${formatCurrencyAmount(totalPaid)} (${activePlanFull}).`
                        : 'Free enrollment — no payment transactions recorded.'}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {modalPayments.map((p, idx) => {
                        const isUpgradeStep = idx > 0 || (p.paymentDetails || '').includes('Upgrade:');
                        const isSuccess = !p.status || p.status === 'SUCCESS';
                        return (
                          <div
                            key={p.id || p.transactionId || idx}
                            style={{
                              padding: '13px 15px',
                              borderRadius: '12px',
                              border: isUpgradeStep ? '1.5px solid #c7d2fe' : '1px solid #e2e8f0',
                              background: isUpgradeStep ? 'rgba(90, 112, 211, 0.04)' : '#ffffff',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '6px'
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <span style={{
                                  fontSize: '0.7rem',
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: '9999px',
                                  background: isUpgradeStep ? '#4f46e5' : '#0f172a',
                                  color: '#ffffff',
                                  textTransform: 'uppercase'
                                }}>
                                  #{idx + 1} {isUpgradeStep ? 'Plan Upgrade' : 'Initial Purchase'}
                                </span>
                                <span style={{ fontWeight: 800, fontSize: '0.9rem', color: '#0f172a' }}>
                                  {getPlanLabel(p.planType, true) || activePlanFull}
                                </span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{ fontWeight: 900, fontSize: '1rem', color: '#0f172a' }}>
                                  {formatCurrencyAmount(p.amount, p.currency)}
                                </span>
                                <span style={{
                                  fontSize: '0.68rem',
                                  fontWeight: 800,
                                  padding: '2px 7px',
                                  borderRadius: '6px',
                                  background: isSuccess ? '#ecfdf5' : '#fef2f2',
                                  color: isSuccess ? '#059669' : '#dc2626',
                                  border: isSuccess ? '1px solid #a7f3d0' : '1px solid #fecaca'
                                }}>
                                  {p.status || 'SUCCESS'}
                                </span>
                              </div>
                            </div>

                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '0.76rem', color: '#475569' }}>
                              <span>
                                <i className="fa-regular fa-calendar" style={{ marginRight: '5px' }}></i>
                                {p.createdAt ? new Date(p.createdAt).toLocaleString() : '—'}
                              </span>
                              <span>
                                <i className="fa-solid fa-credit-card" style={{ marginRight: '5px' }}></i>
                                {p.paymentMethod || 'RAZORPAY'}
                              </span>
                              {p.transactionId && (
                                <span style={{ fontFamily: 'monospace', color: '#334155' }}>
                                  Txn: {p.transactionId}
                                </span>
                              )}
                            </div>

                            {p.paymentDetails && (
                              <div style={{ fontSize: '0.74rem', color: '#64748b', background: '#f8fafc', padding: '5px 8px', borderRadius: '6px', border: '1px solid #f1f5f9' }}>
                                {p.paymentDetails}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div style={{
                padding: '14px 24px',
                borderTop: '1px solid var(--border-subtle, #e2e8f0)',
                display: 'flex',
                justifyContent: 'flex-end',
                background: 'var(--bg-surface, #f8fafc)'
              }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setPaymentModalEnrollment(null)}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
