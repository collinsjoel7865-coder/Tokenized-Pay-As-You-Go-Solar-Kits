;; EscrowVault.clar

(define-constant ERR-UNAUTHORIZED u200)
(define-constant ERR-INVALID-LEASE u201)
(define-constant ERR-INSUFFICIENT-FUNDS u202)
(define-constant ERR-TRANSFER-FAILED u203)
(define-constant ERR-LEASE-NOT-COMPLETED u204)
(define-constant ERR-ALREADY-RELEASED u205)
(define-constant ERR-INVALID-AMOUNT u206)
(define-constant ERR-REFUND-EXCEEDS-PAID u207)

(define-data-var leasing-contract principal tx-sender)

(define-map escrow-balances
  uint
  uint
)

(define-map released-to-provider
  uint
  bool
)

(define-map refunded-to-user
  uint
  bool
)

(define-read-only (get-escrow-balance (lease-id uint))
  (default-to u0 (map-get? escrow-balances lease-id))
)

(define-read-only (is-released-to-provider (lease-id uint))
  (default-to false (map-get? released-to-provider lease-id))
)

(define-read-only (is-refunded-to-user (lease-id uint))
  (default-to false (map-get? refunded-to-user lease-id))
)

(define-private (is-leasing-contract)
  (is-eq tx-sender (var-get leasing-contract))
)

(define-public (deposit-for-lease (lease-id uint) (amount uint))
  (begin
    (asserts! (is-leasing-contract) (err ERR-UNAUTHORIZED))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (let ((current (get-escrow-balance lease-id)))
      (map-set escrow-balances lease-id (+ current amount))
      (ok amount)
    )
  )
)

(define-public (release-to-provider (lease-id uint) (amount uint) (provider principal))
  (let ((current-balance (get-escrow-balance lease-id))
        (already-released (is-released-to-provider lease-id)))
    (asserts! (is-leasing-contract) (err ERR-UNAUTHORIZED))
    (asserts! (not already-released) (err ERR-ALREADY-RELEASED))
    (asserts! (>= current-balance amount) (err ERR-INSUFFICIENT-FUNDS))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (try! (contract-call? .PaymentToken transfer amount (as-contract tx-sender) provider none))
    (map-set escrow-balances lease-id (- current-balance amount))
    (map-set released-to-provider lease-id true)
    (print { event: "funds-released-to-provider", lease-id: lease-id, amount: amount, provider: provider })
    (ok amount)
  )
)

(define-public (release-funds (lease-id uint) (amount uint) (user principal))
  (let ((current-balance (get-escrow-balance lease-id))
        (already-refunded (is-refunded-to-user lease-id)))
    (asserts! (is-leasing-contract) (err ERR-UNAUTHORIZED))
    (asserts! (not already-refunded) (err ERR-ALREADY-RELEASED))
    (asserts! (>= current-balance amount) (err ERR-INSUFFICIENT-FUNDS))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (try! (contract-call? .PaymentToken transfer amount (as-contract tx-sender) user none))
    (map-set escrow-balances lease-id (- current-balance amount))
    (map-set refunded-to-user lease-id true)
    (print { event: "refund-released-to-user", lease-id: lease-id, amount: amount, user: user })
    (ok amount)
  )
)

(define-public (emergency-withdraw (lease-id uint) (amount uint) (to principal))
  (let ((balance (get-escrow-balance lease-id)))
    (asserts! (is-leasing-contract) (err ERR-UNAUTHORIZED))
    (asserts! (>= balance amount) (err ERR-INSUFFICIENT-FUNDS))
    (try! (contract-call? .PaymentToken transfer amount (as-contract tx-sender) to none))
    (map-set escrow-balances lease-id (- balance amount))
    (ok amount)
  )
)

(define-public (set-leasing-contract (new-contract principal))
  (begin
    (asserts! (is-eq tx-sender (var-get leasing-contract)) (err ERR-UNAUTHORIZED))
    (var-set leasing-contract new-contract)
    (ok true)
  )
)