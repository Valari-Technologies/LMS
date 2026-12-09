package com.onetutor.live.service;

import com.onetutor.config.ZoomProperties;
import com.onetutor.live.entity.ZoomMeeting;
import com.onetutor.live.repository.ZoomMeetingRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Safety net for attendance finalization: {@code meeting.ended} normally triggers finalization
 * inline from the webhook, but webhooks can be delayed, dropped, or never received at all (host
 * phone battery dies mid-class, network blip on Zoom's side, etc). This periodically sweeps for
 * any meeting that looks finished but hasn't been finalized yet, and retries.
 */
@Component
public class ZoomAttendanceScheduler {

    private static final Logger log = LoggerFactory.getLogger(ZoomAttendanceScheduler.class);

    private final ZoomProperties zoomProperties;
    private final ZoomMeetingRepository zoomMeetingRepository;
    private final ZoomAttendanceFinalizationService finalizationService;

    public ZoomAttendanceScheduler(ZoomProperties zoomProperties,
                                   ZoomMeetingRepository zoomMeetingRepository,
                                   ZoomAttendanceFinalizationService finalizationService) {
        this.zoomProperties = zoomProperties;
        this.zoomMeetingRepository = zoomMeetingRepository;
        this.finalizationService = finalizationService;
    }

    @Scheduled(fixedDelay = 180_000, initialDelay = 60_000)
    public void finalizePendingMeetings() {
        if (!zoomProperties.isConfigured()) {
            return;
        }
        List<ZoomMeeting> pending = zoomMeetingRepository.findPendingFinalization();
        for (ZoomMeeting meeting : pending) {
            try {
                finalizationService.finalize(meeting);
            } catch (Exception e) {
                log.warn("[Zoom] Scheduled attendance finalization failed for meeting #{}: {}",
                        meeting.getZoomMeetingId(), e.getMessage());
            }
        }
    }
}
