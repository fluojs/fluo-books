# Fluo 도서

[English](README.md) · [시리즈 소개](book/README.ko.md)

FluoBlog부터 시작해 더 복잡한 FluoShop을 만든 다음 프레임워크 내부 구조를 살펴봅니다.

| 도서 | 장 수 | 시작 | 목차 |
| --- | ---: | --- | --- |
| 1. FluoBlog | 24 | [소개](book/01-fluoblog/README.ko.md) | [목차](book/01-fluoblog/toc.ko.md) |
| 2. FluoShop | 28 | [소개](book/02-fluoshop/README.ko.md) | [목차](book/02-fluoshop/toc.ko.md) |
| 3. Internals | 20 | [소개](book/03-internals/README.ko.md) | [목차](book/03-internals/toc.ko.md) |

이전 판: [초급](book/beginner/toc.ko.md), [중급](book/intermediate/toc.ko.md), [고급](book/advanced/toc.ko.md).

[편집 가이드](book/EDITORIAL.ko.md) · [시리즈 manifest](book/series.json)

## 검증

Node 24.21.0과 pnpm 10.4.1을 사용합니다.

```sh
pnpm install --frozen-lockfile
pnpm book:check:ko
pnpm book:check
pnpm test
pnpm verify
```

이 저장소는 원고 저장소이며 별도의 프레임워크 또는 애플리케이션 빌드 대상은 없습니다. 검증은 원고와 4장 Vitest 테스트 발견 설정을 검사하며 72장의 완성 애플리케이션을 빌드·실행하지 않습니다. 데이터베이스, 브로커, 메일 또는 결제 제공자가 필요한 실습은 별도 환경이 필요하여 여기서 실행하지 않습니다. 프레임워크 소스, API 계약, 배포 패키지 및 공식 예제는 [fluojs/fluo](https://github.com/fluojs/fluo)가 소유합니다. 원고 링크는 고정 원본 커밋을 참조하며 검사기는 파일과 anchor 근거를 오프라인에서 검증합니다.
