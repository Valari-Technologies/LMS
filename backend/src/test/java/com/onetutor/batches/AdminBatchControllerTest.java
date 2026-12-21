package com.onetutor.batches;

import com.onetutor.batches.controller.AdminBatchController;
import com.onetutor.batches.entity.BatchStatus;
import com.onetutor.batches.service.BatchService;
import com.onetutor.common.PageResponse;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.users.entity.User;
import com.onetutor.users.entity.UserRole;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class AdminBatchControllerTest {

    @Mock
    private BatchService batchService;

    private AdminBatchController controller;
    private User admin;

    @BeforeEach
    void setUp() {
        controller = new AdminBatchController(batchService);
        admin = new User();
        admin.setId(1L);
        admin.setRole(UserRole.admin);
    }

    @Test
    void list_withInvalidStatus_throwsBadRequestInsteadOfSilentlyIgnoringIt() {
        BadRequestException ex = assertThrows(BadRequestException.class,
                () -> controller.list(null, "NOT_A_STATUS", null, 0, 20, admin));
        assertEquals("INVALID_STATUS", ex.getCode());

        verify(batchService, never()).adminList(any(), any(), any(), any(), any());
    }

    @Test
    void list_withAllStatus_passesNullFilterThrough() {
        when(batchService.adminList(any(), isNull(), any(), any(), any())).thenReturn(PageResponse.from(org.springframework.data.domain.Page.empty()));

        controller.list(null, "ALL", null, 0, 20, admin);

        verify(batchService).adminList(isNull(), isNull(), isNull(), isNull(), any());
    }

    @Test
    void list_withValidStatus_parsesItToTheEnum() {
        when(batchService.adminList(any(), any(), any(), any(), any())).thenReturn(PageResponse.from(org.springframework.data.domain.Page.empty()));

        controller.list(null, "active", null, 0, 20, admin);

        ArgumentCaptor<BatchStatus> statusCaptor = ArgumentCaptor.forClass(BatchStatus.class);
        verify(batchService).adminList(isNull(), statusCaptor.capture(), isNull(), isNull(), any());
        assertEquals(BatchStatus.active, statusCaptor.getValue());
    }
}
