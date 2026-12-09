package com.onetutor.live.repository;

import com.onetutor.live.entity.ZoomAttendanceSession;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface ZoomAttendanceSessionRepository extends JpaRepository<ZoomAttendanceSession, Long> {

    Optional<ZoomAttendanceSession> findByZoomJoinInstanceId(String zoomJoinInstanceId);

    /** The currently-open session (no leave recorded yet) for a participant, if any. */
    List<ZoomAttendanceSession> findByZoomParticipantIdAndLeaveTimeIsNull(Long zoomParticipantId);

    List<ZoomAttendanceSession> findByZoomParticipantId(Long zoomParticipantId);

    @Query("SELECT COUNT(s) FROM ZoomAttendanceSession s " +
           "WHERE s.zoomParticipant.zoomMeeting.id = :meetingId AND s.leaveTime IS NULL")
    long countLiveParticipants(@Param("meetingId") Long meetingId);
}
