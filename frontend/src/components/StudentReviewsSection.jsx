import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { submitCourseReview } from '../api/reviews';

export default function StudentReviewsSection({ courses = [] }) {
  const { user, openAuthModal } = useAuth();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState(false);

  const handleOpenModal = () => {
    if (!user) {
      openAuthModal('login');
      return;
    }
    setSelectedCourseId(courses.length > 0 ? String(courses[0].id) : '');
    setRating(5);
    setHoverRating(0);
    setReviewTitle('');
    setReviewComment('');
    setSubmitError('');
    setSubmitSuccess(false);
    setIsModalOpen(true);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (!reviewComment.trim()) return;

    setSubmitting(true);
    setSubmitError('');
    try {
      const combinedComment = reviewTitle.trim()
        ? `${reviewTitle.trim()} — ${reviewComment.trim()}`
        : reviewComment.trim();

      if (selectedCourseId) {
        await submitCourseReview(selectedCourseId, {
          rating: Number(rating) || 5,
          comment: combinedComment,
        });
      }

      setSubmitSuccess(true);
      setTimeout(() => {
        setIsModalOpen(false);
        setReviewTitle('');
        setReviewComment('');
        setSubmitSuccess(false);
      }, 1400);
    } catch (err) {
      setSubmitError(err.response?.data?.message || 'Unable to submit feedback for this course. Only enrolled students can review a course.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="ud-reviews-section">
      <div className="ud-main-container">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '20px',
            padding: '28px 32px',
            borderRadius: '18px',
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.05)',
          }}
        >
          <div style={{ maxWidth: '620px' }}>
            <div className="ud-reviews-badge">
              <i className="fa-solid fa-comment-medical" style={{ color: '#5A70D3', marginRight: '6px' }}></i>
              STUDENT FEEDBACK
            </div>
            <h2 className="ud-section-title" style={{ marginTop: '8px', marginBottom: '6px' }}>
              Share Your Learning Feedback
            </h2>
            <p className="ud-section-subtitle" style={{ margin: 0 }}>
              Tell our team about your course experience, curriculum clarity, and instructor support.
            </p>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={handleOpenModal}
            style={{
              padding: '12px 22px',
              borderRadius: '10px',
              fontWeight: 700,
              fontSize: '0.92rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              cursor: 'pointer',
            }}
          >
            <i className="fa-solid fa-pen-to-square"></i>
            <span>Submit Rating &amp; Comment</span>
          </button>
        </div>
      </div>

      {isModalOpen && (
        <div className="ud-review-modal-backdrop" onClick={() => setIsModalOpen(false)}>
          <div className="ud-review-modal-card" onClick={e => e.stopPropagation()}>
            <div className="ud-review-modal-header">
              <div>
                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: 'var(--ud-black)' }}>
                  Rate &amp; Share Feedback
                </h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--ud-gray)' }}>
                  Your rating and comment are sent directly to our academic team.
                </p>
              </div>
              <button
                type="button"
                className="ud-modal-close-btn"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close feedback modal"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            {submitSuccess ? (
              <div style={{ padding: '36px 20px', textAlign: 'center' }}>
                <div style={{ fontSize: '3rem', color: '#10b981', marginBottom: '14px' }}>
                  <i className="fa-solid fa-circle-check"></i>
                </div>
                <h4 style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--ud-black)', marginBottom: '8px' }}>
                  Thank you for your feedback!
                </h4>
                <p style={{ fontSize: '0.9rem', color: 'var(--ud-gray)', margin: 0 }}>
                  Your rating and comment have been submitted successfully.
                </p>
              </div>
            ) : (
              <form onSubmit={handleFormSubmit} className="ud-review-form">
                {submitError && (
                  <div className="form-error" style={{ marginBottom: '14px' }}>
                    {submitError}
                  </div>
                )}

                <div className="ud-form-group">
                  <label className="ud-form-label">Your Rating</label>
                  <div className="ud-star-picker">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const isHighlighted = (hoverRating || rating) >= star;
                      return (
                        <button
                          key={star}
                          type="button"
                          className="ud-star-picker-btn"
                          onMouseEnter={() => setHoverRating(star)}
                          onMouseLeave={() => setHoverRating(0)}
                          onClick={() => setRating(star)}
                          title={`${star} Star${star > 1 ? 's' : ''}`}
                        >
                          <i
                            className={`fa-star ${isHighlighted ? 'fa-solid' : 'fa-regular'}`}
                            style={{ color: isHighlighted ? '#f59e0b' : '#d1d5db' }}
                          ></i>
                        </button>
                      );
                    })}
                    <span style={{ marginLeft: '12px', fontWeight: 700, fontSize: '0.9rem', color: 'var(--ud-black)' }}>
                      {rating} of 5 Stars
                    </span>
                  </div>
                </div>

                {courses.length > 0 && (
                  <div className="ud-form-group">
                    <label className="ud-form-label">Select Course</label>
                    <select
                      className="ud-form-input"
                      value={selectedCourseId}
                      onChange={e => setSelectedCourseId(e.target.value)}
                      required
                    >
                      {courses.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.categoryName || 'General'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="ud-form-group">
                  <label className="ud-form-label">Headline (Optional)</label>
                  <input
                    type="text"
                    className="ud-form-input"
                    placeholder="Short summary of your experience"
                    value={reviewTitle}
                    onChange={e => setReviewTitle(e.target.value)}
                  />
                </div>

                <div className="ud-form-group">
                  <label className="ud-form-label">Your Comment</label>
                  <textarea
                    rows={4}
                    className="ud-form-input"
                    placeholder="Share your feedback about the course, lectures, and instructors..."
                    value={reviewComment}
                    onChange={e => setReviewComment(e.target.value)}
                    required
                  ></textarea>
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
                  <button
                    type="button"
                    className="ud-btn-secondary"
                    onClick={() => setIsModalOpen(false)}
                    disabled={submitting}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="ud-btn-primary"
                    disabled={submitting || !reviewComment.trim()}
                  >
                    {submitting ? 'Submitting…' : 'Submit Feedback'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
