package com.onetutor.live.repository;

import com.onetutor.live.entity.ZoomParticipant;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface ZoomParticipantRepository extends JpaRepository<ZoomParticipant, Long> {

    Optional<ZoomParticipant> findByZoomMeetingIdAndStudentId(Long zoomMeetingId, Long studentId);

    Optional<ZoomParticipant> findByZoomMeetingIdAndRegistrantId(Long zoomMeetingId, String registrantId);

    @Query("SELECT p FROM ZoomParticipant p WHERE p.zoomMeeting.id = :meetingId " +
           "AND p.student IS NULL AND lower(p.participantEmail) = lower(:email)")
    List<ZoomParticipant> findUnmatchedByMeetingIdAndEmail(@Param("meetingId") Long meetingId, @Param("email") String email);

    List<ZoomParticipant> findByZoomMeetingId(Long zoomMeetingId);
}
