;; EduLicense - Educational Content Licensing & Student Access
;; Manages educational content licensing, student subscriptions, and access control
;; Uses timestamp-based access without block-height dependency

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-already-exists (err u102))
(define-constant err-insufficient-funds (err u103))
(define-constant err-unauthorized (err u104))
(define-constant err-invalid-amount (err u105))
(define-constant err-license-expired (err u106))
(define-constant err-content-inactive (err u107))
(define-constant err-invalid-duration (err u108))
(define-constant err-not-verified (err u109))

;; Duration constants (in seconds)
(define-constant duration-month u2592000) ;; 30 days
(define-constant duration-semester u15552000) ;; 180 days
(define-constant duration-year u31536000) ;; 365 days

;; Data Variables
(define-data-var content-nonce uint u0)
(define-data-var institution-nonce uint u0)
(define-data-var platform-fee-percentage uint u5) ;; 5% platform fee

;; Data Maps

;; Educational content (courses, books, videos, etc.)
(define-map educational-content
  { content-id: uint }
  {
    creator: principal,
    title: (string-ascii 100),
    content-type: (string-ascii 20), ;; "course", "book", "video", "bundle"
    description: (string-ascii 500),
    price-monthly: uint,
    price-semester: uint,
    price-yearly: uint,
    total-licenses-sold: uint,
    total-revenue: uint,
    active: bool,
    content-hash: (string-ascii 64), ;; IPFS hash or content fingerprint
    difficulty-level: (string-ascii 20),
    category: (string-ascii 50)
  }
)

;; Student licenses (time-based access)
(define-map student-licenses
  { student: principal, content-id: uint }
  {
    purchase-timestamp: uint,
    expiry-timestamp: uint,
    license-type: (string-ascii 20), ;; "monthly", "semester", "yearly"
    amount-paid: uint,
    active: bool,
    access-count: uint,
    last-access: uint
  }
)

;; Educational institutions
(define-map institutions
  { institution-id: uint }
  {
    admin: principal,
    name: (string-ascii 100),
    verified: bool,
    total-students: uint,
    bulk-discount: uint, ;; discount percentage for bulk purchases
    active: bool
  }
)

;; Institution bulk licenses
(define-map institution-licenses
  { institution-id: uint, content-id: uint }
  {
    seats-purchased: uint,
    seats-used: uint,
    purchase-timestamp: uint,
    expiry-timestamp: uint,
    price-per-seat: uint,
    active: bool
  }
)

;; Student enrollment in institutions
(define-map student-enrollments
  { student: principal, institution-id: uint }
  {
    enrollment-timestamp: uint,
    verified: bool,
    active: bool
  }
)

;; Content reviews and ratings
(define-map content-reviews
  { content-id: uint, reviewer: principal }
  {
    rating: uint, ;; 1-5 stars
    review-text: (string-ascii 500),
    timestamp: uint,
    helpful-count: uint
  }
)

;; Creator profiles
(define-map creators
  { creator: principal }
  {
    display-name: (string-ascii 50),
    verified: bool,
    total-content: uint,
    total-earnings: uint,
    rating-sum: uint,
    rating-count: uint
  }
)

;; Content prerequisites (dependency tracking)
(define-map content-prerequisites
  { content-id: uint, prerequisite-id: uint }
  { required: bool }
)

;; Student progress tracking
(define-map student-progress
  { student: principal, content-id: uint }
  {
    completion-percentage: uint,
    last-position: (string-ascii 100),
    completed: bool,
    completion-timestamp: uint,
    certificate-issued: bool
  }
)

;; Private Functions

;; Calculate license expiry based on duration type
(define-private (calculate-expiry (start-time uint) (license-type (string-ascii 20)))
  (if (is-eq license-type "monthly")
    (+ start-time duration-month)
    (if (is-eq license-type "semester")
      (+ start-time duration-semester)
      (if (is-eq license-type "yearly")
        (+ start-time duration-year)
        u0
      )
    )
  )
)

;; Calculate platform fee
(define-private (calculate-platform-fee (amount uint))
  (/ (* amount (var-get platform-fee-percentage)) u100)
)

;; Public Functions

;; Register as content creator
(define-public (register-creator (display-name (string-ascii 50)))
  (begin
    (asserts! (is-none (map-get? creators { creator: tx-sender })) err-already-exists)
    (map-set creators
      { creator: tx-sender }
      {
        display-name: display-name,
        verified: false,
        total-content: u0,
        total-earnings: u0,
        rating-sum: u0,
        rating-count: u0
      }
    )
    (ok true)
  )
)

;; Create educational content
(define-public (create-content 
    (title (string-ascii 100))
    (content-type (string-ascii 20))
    (description (string-ascii 500))
    (price-monthly uint)
    (price-semester uint)
    (price-yearly uint)
    (content-hash (string-ascii 64))
    (difficulty-level (string-ascii 20))
    (category (string-ascii 50)))
  (let
    (
      (content-id (+ (var-get content-nonce) u1))
      (creator-data (unwrap! (map-get? creators { creator: tx-sender }) err-not-found))
    )
    (map-set educational-content
      { content-id: content-id }
      {
        creator: tx-sender,
        title: title,
        content-type: content-type,
        description: description,
        price-monthly: price-monthly,
        price-semester: price-semester,
        price-yearly: price-yearly,
        total-licenses-sold: u0,
        total-revenue: u0,
        active: true,
        content-hash: content-hash,
        difficulty-level: difficulty-level,
        category: category
      }
    )
    (map-set creators
      { creator: tx-sender }
      (merge creator-data { total-content: (+ (get total-content creator-data) u1) })
    )
    (var-set content-nonce content-id)
    (ok content-id)
  )
)

;; Purchase student license
(define-public (purchase-license 
    (content-id uint) 
    (license-type (string-ascii 20))
    (current-timestamp uint))
  (let
    (
      (content (unwrap! (map-get? educational-content { content-id: content-id }) err-not-found))
      (price (if (is-eq license-type "monthly")
        (get price-monthly content)
        (if (is-eq license-type "semester")
          (get price-semester content)
          (if (is-eq license-type "yearly")
            (get price-yearly content)
            u0
          )
        )
      ))
      (expiry-time (calculate-expiry current-timestamp license-type))
      (platform-fee (calculate-platform-fee price))
      (creator-payment (- price platform-fee))
    )
    (asserts! (get active content) err-content-inactive)
    (asserts! (> price u0) err-invalid-amount)
    (asserts! (> expiry-time current-timestamp) err-invalid-duration)
    
    ;; Transfer payment to creator
    (try! (stx-transfer? creator-payment tx-sender (get creator content)))
    
    ;; Transfer platform fee to contract
    (try! (stx-transfer? platform-fee tx-sender (as-contract tx-sender)))
    
    ;; Create or update license
    (map-set student-licenses
      { student: tx-sender, content-id: content-id }
      {
        purchase-timestamp: current-timestamp,
        expiry-timestamp: expiry-time,
        license-type: license-type,
        amount-paid: price,
        active: true,
        access-count: u0,
        last-access: current-timestamp
      }
    )
    
    ;; Update content statistics
    (map-set educational-content
      { content-id: content-id }
      (merge content {
        total-licenses-sold: (+ (get total-licenses-sold content) u1),
        total-revenue: (+ (get total-revenue content) price)
      })
    )
    
    ;; Update creator earnings
    (match (map-get? creators { creator: (get creator content) })
      creator-data
        (map-set creators
          { creator: (get creator content) }
          (merge creator-data {
            total-earnings: (+ (get total-earnings creator-data) creator-payment)
          })
        )
      true
    )
    
    (ok true)
  )
)

;; Verify access to content
(define-public (verify-access (content-id uint) (current-timestamp uint))
  (let
    (
      (license (unwrap! (map-get? student-licenses 
        { student: tx-sender, content-id: content-id }) err-not-found))
    )
    (asserts! (get active license) err-license-expired)
    (asserts! (<= current-timestamp (get expiry-timestamp license)) err-license-expired)
    
    ;; Update access statistics
    (map-set student-licenses
      { student: tx-sender, content-id: content-id }
      (merge license {
        access-count: (+ (get access-count license) u1),
        last-access: current-timestamp
      })
    )
    (ok true)
  )
)

;; Register educational institution
(define-public (register-institution (name (string-ascii 100)))
  (let
    (
      (institution-id (+ (var-get institution-nonce) u1))
    )
    (map-set institutions
      { institution-id: institution-id }
      {
        admin: tx-sender,
        name: name,
        verified: false,
        total-students: u0,
        bulk-discount: u10, ;; default 10% discount
        active: true
      }
    )
    (var-set institution-nonce institution-id)
    (ok institution-id)
  )
)

;; Purchase bulk license for institution
(define-public (purchase-bulk-license
    (institution-id uint)
    (content-id uint)
    (seats uint)
    (duration-type (string-ascii 20))
    (current-timestamp uint))
  (let
    (
      (institution (unwrap! (map-get? institutions { institution-id: institution-id }) err-not-found))
      (content (unwrap! (map-get? educational-content { content-id: content-id }) err-not-found))
      (base-price (if (is-eq duration-type "semester")
        (get price-semester content)
        (get price-yearly content)))
      (discount (get bulk-discount institution))
      (price-per-seat (- base-price (/ (* base-price discount) u100)))
      (total-price (* price-per-seat seats))
      (expiry-time (calculate-expiry current-timestamp duration-type))
      (platform-fee (calculate-platform-fee total-price))
      (creator-payment (- total-price platform-fee))
    )
    (asserts! (is-eq tx-sender (get admin institution)) err-unauthorized)
    (asserts! (get active institution) err-unauthorized)
    (asserts! (> seats u0) err-invalid-amount)
    
    ;; Transfer payment
    (try! (stx-transfer? creator-payment tx-sender (get creator content)))
    (try! (stx-transfer? platform-fee tx-sender (as-contract tx-sender)))
    
    ;; Create bulk license
    (map-set institution-licenses
      { institution-id: institution-id, content-id: content-id }
      {
        seats-purchased: seats,
        seats-used: u0,
        purchase-timestamp: current-timestamp,
        expiry-timestamp: expiry-time,
        price-per-seat: price-per-seat,
        active: true
      }
    )
    
    (ok true)
  )
)

;; Enroll student in institution
(define-public (enroll-student 
    (student principal) 
    (institution-id uint)
    (current-timestamp uint))
  (let
    (
      (institution (unwrap! (map-get? institutions { institution-id: institution-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get admin institution)) err-unauthorized)
    (map-set student-enrollments
      { student: student, institution-id: institution-id }
      {
        enrollment-timestamp: current-timestamp,
        verified: true,
        active: true
      }
    )
    (map-set institutions
      { institution-id: institution-id }
      (merge institution {
        total-students: (+ (get total-students institution) u1)
      })
    )
    (ok true)
  )
)

;; Grant institutional access to student
(define-public (grant-institutional-access
    (student principal)
    (institution-id uint)
    (content-id uint)
    (current-timestamp uint))
  (let
    (
      (institution (unwrap! (map-get? institutions { institution-id: institution-id }) err-not-found))
      (bulk-license (unwrap! (map-get? institution-licenses 
        { institution-id: institution-id, content-id: content-id }) err-not-found))
      (enrollment (unwrap! (map-get? student-enrollments
        { student: student, institution-id: institution-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get admin institution)) err-unauthorized)
    (asserts! (get verified enrollment) err-not-verified)
    (asserts! (< (get seats-used bulk-license) (get seats-purchased bulk-license)) err-insufficient-funds)
    (asserts! (<= current-timestamp (get expiry-timestamp bulk-license)) err-license-expired)
    
    ;; Grant student access
    (map-set student-licenses
      { student: student, content-id: content-id }
      {
        purchase-timestamp: current-timestamp,
        expiry-timestamp: (get expiry-timestamp bulk-license),
        license-type: "institutional",
        amount-paid: u0,
        active: true,
        access-count: u0,
        last-access: current-timestamp
      }
    )
    
    ;; Update seats used
    (map-set institution-licenses
      { institution-id: institution-id, content-id: content-id }
      (merge bulk-license {
        seats-used: (+ (get seats-used bulk-license) u1)
      })
    )
    (ok true)
  )
)

;; Submit content review
(define-public (submit-review
    (content-id uint)
    (rating uint)
    (review-text (string-ascii 500))
    (current-timestamp uint))
  (let
    (
      (license (unwrap! (map-get? student-licenses 
        { student: tx-sender, content-id: content-id }) err-unauthorized))
      (content (unwrap! (map-get? educational-content { content-id: content-id }) err-not-found))
    )
    (asserts! (and (>= rating u1) (<= rating u5)) err-invalid-amount)
    (asserts! (get active license) err-unauthorized)
    
    (map-set content-reviews
      { content-id: content-id, reviewer: tx-sender }
      {
        rating: rating,
        review-text: review-text,
        timestamp: current-timestamp,
        helpful-count: u0
      }
    )
    
    ;; Update creator rating
    (match (map-get? creators { creator: (get creator content) })
      creator-data
        (map-set creators
          { creator: (get creator content) }
          (merge creator-data {
            rating-sum: (+ (get rating-sum creator-data) rating),
            rating-count: (+ (get rating-count creator-data) u1)
          })
        )
      true
    )
    (ok true)
  )
)

;; Update student progress
(define-public (update-progress
    (content-id uint)
    (completion-percentage uint)
    (last-position (string-ascii 100))
    (current-timestamp uint))
  (let
    (
      (license (unwrap! (map-get? student-licenses 
        { student: tx-sender, content-id: content-id }) err-not-found))
    )
    (asserts! (get active license) err-license-expired)
    (asserts! (<= completion-percentage u100) err-invalid-amount)
    
    (map-set student-progress
      { student: tx-sender, content-id: content-id }
      {
        completion-percentage: completion-percentage,
        last-position: last-position,
        completed: (is-eq completion-percentage u100),
        completion-timestamp: (if (is-eq completion-percentage u100) current-timestamp u0),
        certificate-issued: false
      }
    )
    (ok true)
  )
)

;; Issue completion certificate
(define-public (issue-certificate (student principal) (content-id uint))
  (let
    (
      (content (unwrap! (map-get? educational-content { content-id: content-id }) err-not-found))
      (progress (unwrap! (map-get? student-progress 
        { student: student, content-id: content-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender (get creator content)) err-unauthorized)
    (asserts! (get completed progress) err-unauthorized)
    
    (map-set student-progress
      { student: student, content-id: content-id }
      (merge progress { certificate-issued: true })
    )
    (ok true)
  )
)

;; Verify institution (admin only)
(define-public (verify-institution (institution-id uint))
  (let
    (
      (institution (unwrap! (map-get? institutions { institution-id: institution-id }) err-not-found))
    )
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (map-set institutions
      { institution-id: institution-id }
      (merge institution { verified: true })
    )
    (ok true)
  )
)

;; Update platform fee (admin only)
(define-public (update-platform-fee (new-fee uint))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only)
    (asserts! (<= new-fee u20) err-invalid-amount) ;; max 20%
    (var-set platform-fee-percentage new-fee)
    (ok true)
  )
)

;; Read-only functions

(define-read-only (get-content (content-id uint))
  (map-get? educational-content { content-id: content-id })
)

(define-read-only (get-license (student principal) (content-id uint))
  (map-get? student-licenses { student: student, content-id: content-id })
)

(define-read-only (get-institution (institution-id uint))
  (map-get? institutions { institution-id: institution-id })
)

(define-read-only (get-bulk-license (institution-id uint) (content-id uint))
  (map-get? institution-licenses { institution-id: institution-id, content-id: content-id })
)

(define-read-only (get-enrollment (student principal) (institution-id uint))
  (map-get? student-enrollments { student: student, institution-id: institution-id })
)

(define-read-only (get-review (content-id uint) (reviewer principal))
  (map-get? content-reviews { content-id: content-id, reviewer: reviewer })
)

(define-read-only (get-progress (student principal) (content-id uint))
  (map-get? student-progress { student: student, content-id: content-id })
)

(define-read-only (get-creator (creator principal))
  (map-get? creators { creator: creator })
)

(define-read-only (check-access (student principal) (content-id uint) (current-timestamp uint))
  (match (map-get? student-licenses { student: student, content-id: content-id })
    license
      (ok (and 
        (get active license) 
        (<= current-timestamp (get expiry-timestamp license))))
    (ok false)
  )
)

(define-read-only (get-platform-fee)
  (ok (var-get platform-fee-percentage))
)

(define-read-only (get-total-content)
  (ok (var-get content-nonce))
)

(define-read-only (get-total-institutions)
  (ok (var-get institution-nonce))
)