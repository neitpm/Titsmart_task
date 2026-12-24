---
name: qa-mobile-docx-report
description: Use this skill whenever completing functional testing of a feature on Mobile (viewport ~390x844 / 440x956 or Android Capacitor) on this project. Enforces reporting test results in chat and producing a separate Word (.docx) Mobile End-User Guide (`documents/HDSD_Mobile.docx`) with embedded Mobile screenshots for each section.
---

# QA Mobile Feature Testing & Word User Guide Deliverable

Whenever you finish testing a product feature on **Mobile** (or are asked to test a Mobile feature and deliver results), you MUST follow these rules strictly:

## 1. Report Test Results in Chat Only
- Present the QA test results directly in the chat response (pass/fail summary, bugs found with severity and reproduction steps, console/network errors, mobile layout/overlap checks, and verification notes).
- **NEVER** include test results, bug lists, QA status, or testing notes inside the `.docx` User Guide.

## 2. Produce & Maintain a Single Mobile End-User Guide (`documents/HDSD_Mobile.docx`)
- **Maintain ONE single Mobile User Guide Word document** in `documents/HDSD_Mobile.docx` (separate from the Desktop guide `documents/HDSD_Ung_dung.docx`).
- **Append/merge new chapters** into `documents/HDSD_Mobile.docx` rather than creating separate `.docx` files per feature/tab. Keep all previously written chapters intact when adding a new chapter.
- Write the guide from the **end-user's perspective** in clear, friendly Vietnamese explaining how to use the feature on Mobile:
  1. Purpose / Overview of the screen on Mobile.
  2. Step-by-step usage instructions (touch navigation, project selector, quick tabs, KPI cards, actions, floating buttons).
  3. Important notes / tips when using on a phone.
- **Embed Mobile screenshots in every section:**
  - Capture clean Mobile viewport screenshots (`390×844` or `440×956`) using the browser subagent during testing and embed them directly into the `.docx` under the corresponding steps using the `docx` npm package (`ImageRun`, `width` ~ `250px`–`280px` with proportional height so portrait mobile screens fit cleanly).
  - Add a descriptive caption below each embedded image (e.g. `Hình 1.1: ...`).
- Keep formatting clean and consistent with `documents/HDSD_Ung_dung.docx` (Calibri/Segoe UI, clear hierarchy of Heading 1 / Heading 2 / Body / Bullet lists, primary color `#002060`, page numbers, and clean spacing).

## 3. Data Safety During Mobile Testing
- Only create/edit/delete test data on the designated test project `test ứng dụng` (`GIAM_SAT_CONG_TRINH_CC1`) or test user `kiemtra`.
- Never mutate real production projects (`TSM - VIETTEL HĐ TRƯỜNG XUÂN`, `SƯ ĐOÀN 5`, etc.).
