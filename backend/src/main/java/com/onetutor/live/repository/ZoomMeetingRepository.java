package com.onetutor.live.repository;

import com.onetutor.live.entity.ZoomMeeting;
import com.onetutor.live.entity.ZoomMeetingStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Repository
public interface ZoomMeetingRepository extends JpaRepository<ZoomMeeting, Long> {

    Optional<ZoomMeeting> findBySessionId(Long sessionId);

    Optional<ZoomMeeting> findByZoomMeetingId(Long zoomMeetingId);

    /**
     * Safety net for the attendance finalization job: any meeting Zoom has told us is ENDED,
     * or whose scheduled class window closed well in the past (covers a missed/lost
     * meeting.ended webhook), that hasn't been finalized yet.
     */
    @Query("SELECT zm FROM ZoomMeeting zm JOIN zm.session s " +
           "WHERE zm.attendanceFinalized = false AND (zm.status = 'ENDED' OR s.endTime < :staleBefore)")
    List<ZoomMeeting> findPendingFinalization(@Param("staleBefore") Instant staleBefore);

    default List<ZoomMeeting> findPendingFinalization() {
        return findPendingFinalization(Instant.now().minusSeconds(1800));
    }

    boolean existsByStatus(ZoomMeetingStatus status);
}
