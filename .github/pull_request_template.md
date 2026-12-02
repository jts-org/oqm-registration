## Summary
- Linked issue: #

## Checklist
- [ ] Tests added/updated and passing
- [ ] No secrets committed
- [ ] API contract adhered to
- [ ] Updated docs/skills if schema or flows changed
- [ ] Global review checklist completed (`review-checklist.instructions.md`)
- [ ] Frontend review checklist completed if PR includes frontend changes (`oqm-registration-frontend.review-checklist.instructions.md`)
- [ ] For tracked work, reusable patterns are recorded in
	`tracks/<track-name>/lessons.md`; durable promotions follow
	`continuous-learning`

---

## Frontend Checklist (only if PR touches `web/`)
<details>
<summary>Expand frontend checklist</summary>

### 📱 Mobile‑First & Responsiveness
- [ ] Layout works at 320px width without horizontal scrolling
- [ ] Uses flexible layouts and does not introduce fixed layout widths that cause overflow
- [ ] Uses MUI responsive props (`sx={{ ... }}`)
- [ ] Touch targets ≥ 48×48 px
- [ ] No hover-only interactions; tap equivalents exist
- [ ] Changed navigation adapts to mobile when navigation is in scope
- [ ] Forms usable with mobile keyboard open
- [ ] Validation messages visible on small screens

### 🎨 Theme & Styling
- [ ] Uses the existing MUI theme provider and theme tokens
- [ ] No hardcoded colors, spacing, or fonts
- [ ] Uses MUI styling system (`sx`, styled components)
- [ ] Component supports dark/light/sport themes

### 🌍 Localization
- [ ] All user-facing text uses translation keys
- [ ] Locale JSON follows the repository's Unicode-escape convention
- [ ] No hardcoded strings

### 🧭 Accessibility
- [ ] Keyboard navigation works
- [ ] ARIA roles/labels applied
- [ ] Screen reader announcements for modals/loaders
- [ ] Focus management correct

### ⚙️ API & Loading
- [ ] API calls use `VITE_GAS_BASE_URL`
- [ ] Conflicting input is disabled during API operations; a global overlay is used when the operation affects the whole screen
- [ ] Errors use correct notification type (inline/toast/modal)

### 🧱 Architecture
- [ ] Feature code under `web/src/features/<feature>/`
- [ ] Pages contain no business logic
- [ ] Shared components under `web/src/shared/`
- [ ] Shared and infrastructure modules do not import features; cross-feature composition is owned by pages or widgets

### 🧪 Testing
- [ ] Tests colocated with components
- [ ] Tested at 375x812, 768x1024, and at least 1280px when layout or interaction changed

</details>
