PDF.js — 약관 PDF 검색용 로컬 번들
=====================================

  pdf.min.js         PDF.js 3.11.174 (Mozilla, Apache License 2.0)
  pdf.worker.min.js  같은 버전의 워커 스크립트

출처: https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js
      https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js
라이선스 원문은 각 파일 맨 위 주석(@licstart)에 들어 있습니다.

쓰는 곳
  · [상담 도구 > 약관 PDF 검색]에서 올린 PDF의 글자를 브라우저 안에서만 읽습니다.
  · 인터넷이 없어도, 카톡용 단일 HTML 파일(file://)로 열어도 동작합니다.
    — 웹(GitHub Pages)에서는 pdf.worker.min.js 를 웹 워커로 띄우고,
      file:// 이나 단일 파일에서는 워커를 띄울 수 없어 메인 스레드에서 처리합니다
      (PDFWorkerUtil.isWorkerDisabled = true, pdf.worker.min.js 를 일반 스크립트로 미리 읽어 둔 방식).
  · 파일은 서버로 보내지 않습니다. 브라우저 메모리에서만 열리고, 새 PDF를 올리거나 탭을 닫으면 사라집니다.
