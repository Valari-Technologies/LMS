package com.onetutor.contents.service;

import com.onetutor.audit.service.AuditService;
import com.onetutor.batches.service.TrainerScopeService;
import com.onetutor.common.exceptions.BadRequestException;
import com.onetutor.common.exceptions.NotFoundException;
import com.onetutor.contents.dto.*;
import com.onetutor.contents.entity.Content;
import com.onetutor.contents.entity.ContentResource;
import com.onetutor.contents.entity.ContentStatus;
import com.onetutor.contents.entity.ContentType;
import com.onetutor.contents.entity.Resource;
import com.onetutor.contents.repository.ContentRepository;
import com.onetutor.contents.repository.ContentResourceRepository;
import com.onetutor.contents.repository.ResourceRepository;
import com.onetutor.media.entity.MediaAsset;
import com.onetutor.media.repository.MediaAssetRepository;
import com.onetutor.courses.repository.CourseRepository;
import com.onetutor.sections.entity.Section;
import com.onetutor.sections.repository.SectionRepository;
import com.onetutor.users.entity.User;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@Transactional
public class ContentService {

    private final ContentRepository contentRepository;
    private final ResourceRepository resourceRepository;
    private final ContentResourceRepository contentResourceRepository;
    private final MediaAssetRepository mediaAssetRepository;
    private final SectionRepository sectionRepository;
    private final CourseRepository courseRepository;
    private final AuditService auditService;
    private final com.onetutor.subtitles.service.SubtitleService subtitleService;
    private final TrainerScopeService trainerScopeService;
    @jakarta.persistence.PersistenceContext
    private jakarta.persistence.EntityManager entityManager;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private com.onetutor.media.service.CloudinaryService cloudinaryService;

    public ContentService(ContentRepository contentRepository,
                           ResourceRepository resourceRepository,
                           ContentResourceRepository contentResourceRepository,
                           MediaAssetRepository mediaAssetRepository,
                           SectionRepository sectionRepository,
                           CourseRepository courseRepository,
                           AuditService auditService,
                           @org.springframework.context.annotation.Lazy com.onetutor.subtitles.service.SubtitleService subtitleService,
                           TrainerScopeService trainerScopeService) {
        this.contentRepository = contentRepository;
        this.resourceRepository = resourceRepository;
        this.contentResourceRepository = contentResourceRepository;
        this.mediaAssetRepository = mediaAssetRepository;
        this.sectionRepository = sectionRepository;
        this.courseRepository = courseRepository;
        this.auditService = auditService;
        this.subtitleService = subtitleService;
        this.trainerScopeService = trainerScopeService;
    }

    private void assertActorOwnsSection(User actor, Section section) {
        Long courseId = (section != null && section.getCourse() != null) ? section.getCourse().getId() : null;
        trainerScopeService.assertOwnsCourse(actor, courseId);
    }

    public List<ContentResponse> listBySection(Long sectionId) {
        return contentRepository.findBySectionIdOrderByDisplayOrderAsc(sectionId)
                .stream().map(this::toResponse).toList();
    }

    @Transactional
    public ContentResponse create(Long sectionId, ContentRequest req, User actor) {
        Section section = sectionRepository.findById(sectionId)
                .orElseThrow(() -> new NotFoundException("SECTION_NOT_FOUND", "Section not found"));
        assertActorOwnsSection(actor, section);

        Content content = new Content();
        content.setSection(section);
        applyRequest(content, req);
        content.setDisplayOrder((int) contentRepository.countBySectionId(sectionId));
        boolean isPending = requiresPublishApproval(actor, section.getCourse())
                || (section.getCourse() != null && section.getCourse().isPendingApproval());
        if (isPending) {
            content.setStatus(ContentStatus.pending_approval);
            if (section.getCourse() != null) {
                section.getCourse().setPendingApproval(true);
                courseRepository.save(section.getCourse());
            }
        }
        contentRepository.save(content);

        if (content.getContentType() == ContentType.VIDEO || isVideoMedia(content.getMediaReference())) {
            try {
                subtitleService.processSubtitlesAsync(content.getId());
            } catch (Exception ignored) {}
        }

        auditService.log(actor, "CONTENT_CREATED", "content", content.getId(),
                "Created content '" + content.getTitle() + "' in section " + sectionId);
        return toResponse(content);
    }

    @Transactional
    public ContentResponse update(Long id, ContentRequest req, User actor) {
        Content content = findOrThrow(id);
        assertActorOwnsSection(actor, content.getSection());
        applyRequest(content, req);
        com.onetutor.courses.entity.Course ownerCourse = content.getSection() != null ? content.getSection().getCourse() : null;
        if (requiresPublishApproval(actor, ownerCourse)) {
            content.setStatus(ContentStatus.pending_approval);
            if (ownerCourse != null) {
                ownerCourse.setPendingApproval(true);
                courseRepository.save(ownerCourse);
            }
        }
        contentRepository.save(content);

        if (content.getContentType() == ContentType.VIDEO || isVideoMedia(content.getMediaReference())) {
            try {
                subtitleService.processSubtitlesAsync(content.getId());
            } catch (Exception ignored) {}
        }

        auditService.log(actor, "CONTENT_UPDATED", "content", content.getId(),
                "Updated content '" + content.getTitle() + "'");
        return toResponse(content);
    }

    @Transactional
    public void delete(Long id, boolean force, User actor) {
        Content content = findOrThrow(id);
        assertActorOwnsSection(actor, content.getSection());
        if (force) {
            // Delete student progress referencing this content
            entityManager.createNativeQuery("DELETE FROM progress WHERE content_id = :id")
                    .setParameter("id", id)
                    .executeUpdate();
            // Delete content_resources referencing this content
            entityManager.createNativeQuery("DELETE FROM content_resources WHERE content_id = :id")
                    .setParameter("id", id)
                    .executeUpdate();
            // Delete legacy resources referencing this content
            entityManager.createNativeQuery("DELETE FROM resources WHERE content_id = :id")
                    .setParameter("id", id)
                    .executeUpdate();
            // Delete the content record
            contentRepository.delete(content);
            auditService.log(actor, "CONTENT_DELETED", "content", id,
                    "Permanently deleted content '" + content.getTitle() + "'");
        } else {
            content.setStatus(ContentStatus.archived);
            contentRepository.save(content);
            auditService.log(actor, "CONTENT_ARCHIVED", "content", id,
                    "Archived content '" + content.getTitle() + "'");
        }

        com.onetutor.courses.entity.Course ownerCourse = content.getSection() != null ? content.getSection().getCourse() : null;
        if (ownerCourse != null && requiresPublishApproval(actor, ownerCourse)) {
            ownerCourse.setPendingApproval(true);
            courseRepository.save(ownerCourse);
        }
    }

    @Transactional
    public void archive(Long id, User actor) {
        delete(id, false, actor);
    }

    @Transactional
    public void restore(Long id, User actor) {
        Content content = findOrThrow(id);
        assertActorOwnsSection(actor, content.getSection());
        content.setStatus(ContentStatus.active);
        contentRepository.save(content);

        com.onetutor.courses.entity.Course ownerCourse = content.getSection() != null ? content.getSection().getCourse() : null;
        if (ownerCourse != null && requiresPublishApproval(actor, ownerCourse)) {
            ownerCourse.setPendingApproval(true);
            courseRepository.save(ownerCourse);
        }

        auditService.log(actor, "CONTENT_RESTORED", "content", id,
                "Restored content '" + content.getTitle() + "'");
    }

    @Transactional
    public void reorder(Long sectionId, List<Long> orderedIds, User actor) {
        Section targetSection = sectionRepository.findById(sectionId)
                .orElseThrow(() -> new NotFoundException("SECTION_NOT_FOUND", "Section not found"));
        assertActorOwnsSection(actor, targetSection);
        List<Content> contents = contentRepository.findBySectionIdOrderByDisplayOrderAsc(sectionId);
        for (Content c : contents) {
            if (!orderedIds.contains(c.getId())) {
                throw new BadRequestException("INVALID_REORDER", "Reorder list is missing content id " + c.getId());
            }
        }
        for (int i = 0; i < orderedIds.size(); i++) {
            Long id = orderedIds.get(i);
            Content content = contents.stream().filter(c -> c.getId().equals(id)).findFirst()
                    .orElseThrow(() -> new BadRequestException("INVALID_REORDER", "Content " + id + " does not belong to this section"));
            content.setDisplayOrder(i);
        }
        contentRepository.saveAll(contents);

        if (!contents.isEmpty() && contents.get(0).getSection() != null && contents.get(0).getSection().getCourse() != null) {
            com.onetutor.courses.entity.Course ownerCourse = contents.get(0).getSection().getCourse();
            if (requiresPublishApproval(actor, ownerCourse)) {
                ownerCourse.setPendingApproval(true);
                courseRepository.save(ownerCourse);
            }
        }

        auditService.log(actor, "CONTENT_REORDERED", "section", sectionId, "Reordered contents");
    }

    private boolean requiresPublishApproval(User actor, com.onetutor.courses.entity.Course course) {
        if (actor == null) return false;
        if (actor.getRole() == com.onetutor.users.entity.UserRole.content_creator) return true;
        return actor.getRole() == com.onetutor.users.entity.UserRole.admin
                && course != null
                && course.getStatus() == com.onetutor.courses.entity.CourseStatus.published;
    }

    @Transactional
    public ResourceResponse addResource(Long contentId, ResourceRequest req, User actor) {
        Content content = findOrThrow(contentId);
        assertActorOwnsSection(actor, content.getSection());
        Resource resource = new Resource();
        resource.setContent(content);
        resource.setType(req.type());
        resource.setName(req.name());
        resource.setUrl(req.url());
        resource.setDisplayOrder((int) resourceRepository.findByContentIdOrderByDisplayOrderAsc(contentId).size());
        resourceRepository.save(resource);

        // Also mirror into content_resources table
        ContentResource cr = new ContentResource();
        cr.setContent(content);
        cr.setResourceType("link".equalsIgnoreCase(req.type()) ? "link" : "file");
        cr.setTitle(req.name());
        cr.setDescription(req.url());
        cr.setDisplayOrder(resource.getDisplayOrder());
        contentResourceRepository.save(cr);

        auditService.log(actor, "RESOURCE_ADDED", "content", contentId, "Added resource '" + req.name() + "'");
        return toResourceResponse(resource);
    }

    public List<ResourceResponse> listResources(Long contentId) {
        return resourceRepository.findByContentIdOrderByDisplayOrderAsc(contentId)
                .stream().map(this::toResourceResponse).toList();
    }

    public List<ResourceResponse> listResourcesByCourse(Long courseId) {
        return resourceRepository.findByCourseId(courseId)
                .stream().map(this::toResourceResponse).toList();
    }

    @Transactional
    public ResourceResponse updateResource(Long resourceId, ResourceRequest req, User actor) {
        Resource resource = resourceRepository.findById(resourceId)
                .orElseThrow(() -> new NotFoundException("RESOURCE_NOT_FOUND", "Resource not found"));
        assertActorOwnsSection(actor, resource.getContent() != null ? resource.getContent().getSection() : null);

        String oldName = resource.getName();
        String oldUrl = resource.getUrl();

        if (req.type() != null && !req.type().isBlank()) resource.setType(req.type());
        if (req.name() != null && !req.name().isBlank()) resource.setName(req.name());
        if (req.url() != null && !req.url().isBlank()) resource.setUrl(req.url());

        resourceRepository.save(resource);

        // Sync mirrored ContentResource if present
        if (resource.getContent() != null) {
            List<ContentResource> crList = contentResourceRepository.findByContentIdOrderByDisplayOrderAsc(resource.getContent().getId());
            for (ContentResource cr : crList) {
                if ((oldName != null && oldName.equals(cr.getTitle())) || (oldUrl != null && oldUrl.equals(cr.getDescription()))) {
                    cr.setTitle(resource.getName());
                    cr.setDescription(resource.getUrl());
                    cr.setResourceType("link".equalsIgnoreCase(resource.getType()) ? "link" : "file");
                    contentResourceRepository.save(cr);
                    break;
                }
            }
        }

        auditService.log(actor, "RESOURCE_UPDATED", "resource", resourceId, "Updated resource '" + resource.getName() + "'");
        return toResourceResponse(resource);
    }

    @Transactional
    public void deleteResource(Long resourceId, User actor) {
        Resource resource = resourceRepository.findById(resourceId)
                .orElseThrow(() -> new NotFoundException("RESOURCE_NOT_FOUND", "Resource not found"));
        assertActorOwnsSection(actor, resource.getContent() != null ? resource.getContent().getSection() : null);

        String name = resource.getName();
        String url = resource.getUrl();
        Long contentId = resource.getContent() != null ? resource.getContent().getId() : null;

        resourceRepository.delete(resource);

        // Sync mirrored ContentResource if present
        if (contentId != null) {
            List<ContentResource> crList = contentResourceRepository.findByContentIdOrderByDisplayOrderAsc(contentId);
            for (ContentResource cr : crList) {
                if ((name != null && name.equals(cr.getTitle())) || (url != null && url.equals(cr.getDescription()))) {
                    contentResourceRepository.delete(cr);
                    break;
                }
            }
        }

        auditService.log(actor, "RESOURCE_DELETED", "resource", resourceId, "Deleted resource '" + name + "'");
    }

    public List<ContentResourceResponse> listContentResources(Long contentId) {
        return contentResourceRepository.findByContentIdOrderByDisplayOrderAsc(contentId)
                .stream().map(ContentResourceResponse::from).toList();
    }

    @Transactional
    public ContentResourceResponse addContentResource(Long contentId, ContentResourceRequest req, User actor) {
        Content content = findOrThrow(contentId);
        assertActorOwnsSection(actor, content.getSection());
        ContentResource cr = new ContentResource();
        cr.setContent(content);

        if (req.mediaAssetId() != null) {
            MediaAsset asset = mediaAssetRepository.findById(req.mediaAssetId())
                    .orElseThrow(() -> new NotFoundException("MEDIA_NOT_FOUND", "Media asset not found"));
            cr.setMediaAsset(asset);
        }
        cr.setResourceType(req.resourceType() != null && !req.resourceType().isBlank() ? req.resourceType().toLowerCase() : "file");
        cr.setTitle(req.title());
        cr.setDescription(req.description());
        int count = contentResourceRepository.findByContentIdOrderByDisplayOrderAsc(contentId).size();
        cr.setDisplayOrder(req.displayOrder() != null ? req.displayOrder() : count);

        contentResourceRepository.save(cr);

        auditService.log(actor, "CONTENT_RESOURCE_ADDED", "content", contentId,
                "Added content resource '" + cr.getTitle() + "' to content " + contentId);
        return ContentResourceResponse.from(cr);
    }

    @Transactional
    public ContentResourceResponse updateContentResource(Long resourceId, ContentResourceRequest req, User actor) {
        ContentResource cr = contentResourceRepository.findById(resourceId)
                .orElseThrow(() -> new NotFoundException("RESOURCE_NOT_FOUND", "Content resource not found"));
        assertActorOwnsSection(actor, cr.getContent() != null ? cr.getContent().getSection() : null);

        if (req.mediaAssetId() != null) {
            MediaAsset asset = mediaAssetRepository.findById(req.mediaAssetId())
                    .orElseThrow(() -> new NotFoundException("MEDIA_NOT_FOUND", "Media asset not found"));
            cr.setMediaAsset(asset);
        }
        if (req.resourceType() != null) cr.setResourceType(req.resourceType().toLowerCase());
        if (req.title() != null) cr.setTitle(req.title());
        if (req.description() != null) cr.setDescription(req.description());
        if (req.displayOrder() != null) cr.setDisplayOrder(req.displayOrder());

        contentResourceRepository.save(cr);

        auditService.log(actor, "CONTENT_RESOURCE_UPDATED", "content_resource", resourceId,
                "Updated content resource " + resourceId);
        return ContentResourceResponse.from(cr);
    }

    @Transactional
    public void deleteContentResource(Long resourceId, User actor) {
        ContentResource cr = contentResourceRepository.findById(resourceId)
                .orElseThrow(() -> new NotFoundException("RESOURCE_NOT_FOUND", "Content resource not found"));
        assertActorOwnsSection(actor, cr.getContent() != null ? cr.getContent().getSection() : null);
        contentResourceRepository.delete(cr);
        auditService.log(actor, "CONTENT_RESOURCE_DELETED", "content_resource", resourceId,
                "Deleted content resource " + resourceId);
    }

    private void applyRequest(Content content, ContentRequest req) {
        ContentType type;
        try {
            type = ContentType.valueOf(req.contentType().trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("INVALID_CONTENT_TYPE",
                    "contentType must be one of VIDEO, PDF, IMAGE, DOWNLOAD, EXTERNAL_LINK, LINK, RESOURCE, NIL");
        }
        content.setTitle(req.title());
        content.setDescription(req.description());
        content.setContentType(type);
        if (type == ContentType.NIL) {
            content.setMediaReference(null);
            content.setCloudinaryPublicId(null);
            content.setCloudinaryFormat(null);
            content.setAccessMode("public");
        } else {
            applyMediaReference(content, req.mediaReference());
        }
        content.setCompletionRule(req.completionRule() != null ? req.completionRule() : "DEFAULT");
    }

    private void applyMediaReference(Content content, String rawRef) {
        if (rawRef == null || rawRef.isBlank()) {
            content.setMediaReference(null);
            content.setCloudinaryPublicId(null);
            content.setCloudinaryFormat(null);
            content.setAccessMode("public");
            return;
        }
        String trimmed = rawRef.trim();
        // Preserve existing internal video backing when editing an existing lesson
        if (trimmed.startsWith("secure-video://lesson/")) {
            return;
        }
        if (isYouTubeUrl(trimmed)) {
            content.setMediaReference(trimmed);
            content.setCloudinaryPublicId(null);
            content.setCloudinaryFormat(null);
            content.setAccessMode("public");
            return;
        }
        Long assetId = extractMediaAssetId(trimmed);
        if (assetId != null) {
            var assetOpt = mediaAssetRepository.findById(assetId);
            if (assetOpt.isPresent()) {
                MediaAsset asset = assetOpt.get();
                if (asset.getCloudinaryPublicId() != null && !asset.getCloudinaryPublicId().isBlank()) {
                    content.setCloudinaryPublicId(asset.getCloudinaryPublicId());
                    content.setCloudinaryFormat(asset.getCloudinaryFormat());
                    content.setAccessMode(asset.getAccessMode() != null ? asset.getAccessMode() : "authenticated");
                    content.setMediaReference("cloudinary://" + content.getAccessMode() + "/" + asset.getCloudinaryPublicId());
                    return;
                }
                String assetPath = asset.getStoragePath();
                if (assetPath != null && assetPath.contains("cloudinary.com/") && assetPath.contains("/video/") && cloudinaryService != null) {
                    bindCloudinaryVideoRef(content, assetPath);
                    return;
                }
                content.setMediaReference(assetPath != null && !assetPath.isBlank() ? assetPath : "/api/v1/media/files/" + assetId);
                content.setCloudinaryPublicId(null);
                content.setCloudinaryFormat(null);
                content.setAccessMode("public");
                return;
            }
        }
        if (trimmed.startsWith("cloudinary://")) {
            String withoutScheme = trimmed.substring("cloudinary://".length());
            int slash = withoutScheme.indexOf('/');
            String mode = slash > 0 ? withoutScheme.substring(0, slash) : "authenticated";
            String publicId = slash > 0 ? withoutScheme.substring(slash + 1) : withoutScheme;
            content.setCloudinaryPublicId(publicId);
            content.setAccessMode(mode);
            content.setMediaReference(trimmed);
            return;
        }
        if (trimmed.contains("cloudinary.com/") && trimmed.contains("/video/") && cloudinaryService != null) {
            bindCloudinaryVideoRef(content, trimmed);
            return;
        }
        content.setMediaReference(trimmed);
        content.setCloudinaryPublicId(null);
        content.setCloudinaryFormat(null);
        content.setAccessMode("public");
    }

    private void bindCloudinaryVideoRef(Content content, String url) {
        var parsed = cloudinaryService.parseCloudinaryUrl(url);
        if (parsed != null && parsed.get("public_id") != null && !parsed.get("public_id").isBlank()) {
            String publicId = parsed.get("public_id");
            String format = parsed.get("format");
            String deliveryType = parsed.getOrDefault("delivery_type", "upload");
            if ("upload".equalsIgnoreCase(deliveryType)) {
                if (cloudinaryService.migrateVideoToAuthenticated(publicId)) {
                    deliveryType = "authenticated";
                }
            }
            content.setCloudinaryPublicId(publicId);
            content.setCloudinaryFormat(format);
            content.setAccessMode(deliveryType);
            content.setMediaReference("cloudinary://" + deliveryType + "/" + publicId);
            return;
        }
        content.setMediaReference(url);
    }

    private Long extractMediaAssetId(String ref) {
        if (ref == null) return null;
        java.util.regex.Matcher secureMatcher = java.util.regex.Pattern.compile("secure-video://media/(\\d+)").matcher(ref);
        if (secureMatcher.find()) {
            return Long.parseLong(secureMatcher.group(1));
        }
        java.util.regex.Matcher fileMatcher = java.util.regex.Pattern.compile("/media/files/(\\d+)").matcher(ref);
        if (fileMatcher.find()) {
            return Long.parseLong(fileMatcher.group(1));
        }
        return null;
    }

    private boolean isYouTubeUrl(String ref) {
        if (ref == null) return false;
        String lower = ref.toLowerCase();
        return lower.contains("youtube.com") || lower.contains("youtu.be");
    }

    public Content findOrThrow(Long id) {
        return contentRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("CONTENT_NOT_FOUND", "Content not found"));
    }

    public ContentResponse toResponse(Content c) {
        List<ResourceResponse> resources = resourceRepository.findByContentIdOrderByDisplayOrderAsc(c.getId())
                .stream().map(this::toResourceResponse).toList();
        List<ContentResourceResponse> contentResources = contentResourceRepository.findByContentIdOrderByDisplayOrderAsc(c.getId())
                .stream().map(ContentResourceResponse::from).toList();

        String mediaRef = resolveExposedMediaReference(c);

        return new ContentResponse(
                c.getId(), c.getSection().getId(), c.getTitle(), c.getDescription(),
                c.getContentType().name(), mediaRef, c.getDisplayOrder(),
                c.getCompletionRule(), c.getStatus().name(), resources, contentResources, c.getCreatedAt(),
                c.getSubtitleUrl(),
                c.getSubtitleStatus() != null ? c.getSubtitleStatus().name() : "PENDING",
                c.getSubtitleLanguage() != null ? c.getSubtitleLanguage() : "en",
                c.getSubtitleSourceLanguage(),
                c.getSubtitleGeneratedAt(),
                c.getSubtitleError(),
                c.getSubtitleProgress()
        );
    }

    private String resolveExposedMediaReference(Content c) {
        String raw = c.getMediaReference();
        if (isYouTubeUrl(raw)) {
            return raw;
        }
        if (c.isVideoBacked()) {
            if ((raw != null && !raw.isBlank()) || (c.getCloudinaryPublicId() != null && !c.getCloudinaryPublicId().isBlank())) {
                return "secure-video://lesson/" + c.getId();
            }
        }
        return resolveCloudinaryUrl(raw);
    }

    private String resolveCloudinaryUrl(String mediaRef) {
        if (mediaRef == null || !mediaRef.contains("/media/files/")) {
            return mediaRef;
        }
        try {
            java.util.regex.Matcher m = java.util.regex.Pattern.compile("/media/files/(\\d+)").matcher(mediaRef);
            if (m.find()) {
                Long assetId = Long.parseLong(m.group(1));
                var assetOpt = mediaAssetRepository.findById(assetId);
                if (assetOpt.isPresent()) {
                    MediaAsset asset = assetOpt.get();
                    if ("video".equalsIgnoreCase(asset.getFileType())) {
                        return "secure-video://media/" + asset.getId();
                    }
                    String cloud = asset.getStoragePath();
                    if (cloud != null && (cloud.startsWith("http://") || cloud.startsWith("https://"))) {
                        return cloud;
                    }
                }
            }
        } catch (Exception ignored) {}
        return mediaRef;
    }

    private ResourceResponse toResourceResponse(Resource r) {
        return new ResourceResponse(r.getId(), r.getType(), r.getName(), r.getUrl(), r.getDisplayOrder());
    }

    private boolean isVideoMedia(String ref) {
        if (ref == null) return false;
        String lower = ref.toLowerCase();
        return lower.endsWith(".mp4") || lower.endsWith(".webm") || lower.endsWith(".mov") || lower.endsWith(".mkv")
                || lower.contains("/media/files/") || lower.startsWith("cloudinary://") || lower.startsWith("secure-video://");
    }
}
