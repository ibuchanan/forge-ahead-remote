# Changelog

All notable changes to this project are documented here.

## [0.5.0] - 2026-12-18

### 🚀 Features

- _(auth)_[**breaking**] Route Isolated Cloud FITs to trusted JWKS
- _(auth)_Allow-list Forge environments and installations
- _(auth)_Add an opt-in FIT replay check
- _(context)_Read the API base URL from the verified FIT
- _(rovo)_Preserve the initial Jira polling update
- _(rovo)_Compact later Jira polling pairs
- _(express)_Observe FIT authentication outcomes
- _(fastify)_Observe FIT authentication outcomes
- _(express)_Expose verified A2A callback context
- _(rovo)_Recognize SDK 1.x send requests
- _(a2a)_[**breaking**] Support unknown JSON-RPC error IDs
- _(health)_Add liveness and readiness reports
- _(health)_Cache readiness reports
- _(health)_Serve Express health probes
- _(auth)_Add a prepared Forge Remote request validator
- _(auth)_[**breaking**] Report every outcome from Forge Remote adapters
- _(auth)_[**breaking**] Return Remote Authentication Failures from validators
- _(auth)_Report audience mismatches as untrusted apps

### 🐛 Bug Fixes

- _(auth)_[**breaking**] VULN-2500616 Bind FITs to a trusted app ID
- _(logging)_Accept ForgeLogger in the remote adapter
- _(a2a)_Derive tenant from FIT Cloud ID
- _(a2a)_Derive user identity from FIT principal
- _(auth)_[**breaking**] Require time-bound FIT claims
- _(auth)_Reuse JWKS key stores across requests
- _(auth)_[**breaking**] Validate Forge trust configuration
- _(auth)_[**breaking**] Redact forwarded OAuth tokens
- _(auth)_[**breaking**] Reserve 502 for JWKS retrieval failures
- _(auth)_[**breaking**] Return generic authentication failures

### 📚 Documentation

- Document agent verification commands
- Consolidate Forge Remote capability specs
- _(glossary)_Define Remote Authentication Outcome
- _(auth)_Document Remote Authentication Failures and outcomes

### ⚙️ Miscellaneous Tasks

- _(changelog)_Rework changelog generation
- _(devtools)_Enforce dependency bans with fallow

## [unreleased]

### 🚀 Features

- _(auth)_[**breaking**] Route Isolated Cloud FITs to trusted JWKS
- _(auth)_Allow-list Forge environments and installations
- _(auth)_Add an opt-in FIT replay check
- _(context)_Read the API base URL from the verified FIT

### 🐛 Bug Fixes

- _(auth)_[**breaking**] VULN-2500616 Bind FITs to a trusted app ID
- _(logging)_Accept ForgeLogger in the remote adapter
- _(a2a)_Derive tenant from FIT Cloud ID
- _(a2a)_Derive user identity from FIT principal
- _(auth)_[**breaking**] Require time-bound FIT claims
- _(auth)_Reuse JWKS key stores across requests
- _(auth)_[**breaking**] Validate Forge trust configuration
- _(auth)_[**breaking**] Redact forwarded OAuth tokens
- _(auth)_[**breaking**] Reserve 502 for JWKS retrieval failures
- _(auth)_[**breaking**] Return generic authentication failures

### 📚 Documentation

- Document agent verification commands

## [0.4.0] - 2026-09-20

### 🚀 Features

- _(fastify)_Add Forge Remote Fastify adapter

### 📚 Documentation

- Explain A2A and Forge Remote boundaries
- _(specs)_Add remote health checks feature spec

### ⚙️ Miscellaneous Tasks

- _(specs)_Remove obsolete vendored reference specs and submodules
- _(specs)_Remove completed implementation specs

## [0.3.0] - 2026-08-23

### 🚀 Features

- _(logging)_Add pure logging subpath
- _(logging)_Add A2A lifecycle records
- _(logging)_Add record logger adapter

## [0.2.0] - 2026-08-15

### 🚀 Features

- _(jwt)_Ship the pure JWT core
- _(context)_Ship the pure Forge Remote Context core
- _(verify)_Ship the root verification shell
- _(verify)_Ship the Auth Header Validator
- _(verify)_Ship Forge Remote request validation
- _(remote)_Lock the public API and dependency boundaries
- _(remote)_Add invocation subpath contract builder
- _(remote)_Add Remote Invocation Contract presets
- _(remote)_Add A2A subpath contract layer
- _(remote)_Add zod-backed A2A stream validation
- _(remote)_Add Remote Agent Signal Mapping
- _(remote)_Add A2A JSON-RPC envelope helpers
- _(remote)_Add Rovo subpath method narrowing
- _(remote)_Add Rovo Agent Connector Formatting
- _(a2a)_Allow start signal summaries
- Align A2A types with @a2a-js/sdk and add Forge Express adapters

### 🐛 Bug Fixes

- _(test)_Deflake tampered-signature verification tests
- _(auth)_Classify unsigned tokens as auth rejections
- _(verify)_Handle optional status in toHttpAuthFailureResponse

### 💼 Other

- Ship CommonJS builds and add pack:check

### 🚜 Refactor

- _(auth)_Deepen remote auth policies
- _(context)_Deepen remote context builder
- _(remote)_Decompose a2a subpath and dedupe JSON-RPC envelope
- _(a2a)_Deduplicate working signal mapping

### 📚 Documentation

- _(remote)_Document extraction proof and migration path
- _(remote)_Move migration notes out of root docs
- _(remote)_Add Forge Remote capability roadmap
- _(remote)_Remove completed extraction spec and tickets
- _(remote)_Plan Remote Invocation Contract and A2A layers
- _(remote)_Mark tickets 17-24 and roadmap themes 1-2 done
- _(remote)_Reconcile future-work tickets with tickets 17-24
- Add Diataxis documentation set
- _(logging)_Document remote logging design

### ⚙️ Miscellaneous Tasks

- _(fallow)_Ignore specs directory
- _(remote)_Add missing package.json export conventions
- _(remote)_Fix import order in expected-claims.ts
- _(devtools)_Set up lefthook

## [0.1.0] - 2026-07-15

### 📚 Documentation

- _(remote)_Specify Forge Remote auth extraction

### ⚙️ Miscellaneous Tasks

- _(remote)_Establish @forge-ahead/remote package baseline
