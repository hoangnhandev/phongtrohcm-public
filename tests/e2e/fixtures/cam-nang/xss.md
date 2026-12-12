---
fixture: true
cover: 'l/lst_demo_01/pho_demo_01'
cover_alt: 'Ảnh minh hoạ'
status: 'published'
title: 'E2E kiểm thử XSS cẩm nang'
slug: 'cn-e2e-xss'
excerpt: 'Bài kiểm thử sanitize markdown.'
category: 'kinh-nghiem'
seo_description: 'Mô tả bài kiểm thử XSS.'
---
Nội dung kiểm thử XSS cho trang cẩm nang.

<script>alert("xss")</script>

<img src=x onerror=alert(1)>

[link độc](javascript:alert(1))

[link ngoài](https://example.com)

![ảnh ngoài](https://evil.example/pixel.png)
