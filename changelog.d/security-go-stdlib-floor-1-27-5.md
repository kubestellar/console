- Raised the `go` directive in `go.mod` from 1.27.0 to 1.27.5, restoring the Go
  standard-library security floor that the 2026-12-28 k8s.io 0.38.0 dependabot
  bump had reset. Ten workflows (`go-version-file: go.mod`) - including the
  pre-merge gate, CodeQL and the e2e suites - were building and analyzing with
  Go 1.27.0, which 21 published stdlib advisories affect (fixes in 1.27.2
  through 1.27.5, among them HTTP/2 trailer memory exhaustion, unbounded Range
  header parsing and the crypto/x509 intermediate-distrust release). The
  release images and the six `GO_VERSION`-pinned workflows already build on
  1.27.5, so this closes the last straggler of the coupled move #25696 set up.
