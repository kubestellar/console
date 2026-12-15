export { FeatureRequestButton } from './FeatureRequestButton'
// FeatureRequestModal is deliberately NOT re-exported from this barrel: the
// barrel is imported eagerly by the app shell (Navbar's FeatureRequestButton,
// AppRoutes' NPSSurvey), and the modal statically imports the remark/rehype
// markdown plugins (via FeedbackDialogs/SubmitFormFields), which would pull
// the whole markdown-family module set into the app-routes entry chunk
// (issue #25883). Every render site already lazy-loads it via safeLazy
// (FeatureRequestButton, CardWrapper, ProfileCard); import it directly from
// './FeatureRequestModal' when a static reference is needed.
export { FeatureRequestList } from './FeatureRequestList'
export { NotificationBadge } from './NotificationBadge'
export { FeedbackModal, FeedbackButton, LinkedInShareButton } from './FeedbackModal'
export { NPSSurvey } from './NPSSurvey'
