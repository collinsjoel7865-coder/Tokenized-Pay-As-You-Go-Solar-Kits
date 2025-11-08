(define-constant ERR-UNAUTHORIZED u100)
(define-constant ERR-INVALID-KIT u101)
(define-constant ERR-INVALID-AMOUNT u102)
(define-constant ERR-INVALID-INTERVAL u103)
(define-constant ERR-LEASE-NOT-FOUND u104)
(define-constant ERR-LEASE-INACTIVE u105)
(define-constant ERR-INSUFFICIENT-PAYMENT u106)
(define-constant ERR-OVERPAYMENT u107)
(define-constant ERR-KIT-NOT-OWNED u108)
(define-constant ERR-TRANSFER-FAILED u109)
(define-constant ERR-ACTIVATION-LOCKED u110)
(define-constant ERR-INVALID-STATUS u111)
(define-constant ERR-ESCROW-NOT-SET u112)
(define-constant ERR-PROVIDER-MISMATCH u113)
(define-constant ERR-PAYMENT-TOO-EARLY u114)
(define-constant ERR-LEASE-COMPLETED u115)

(define-data-var next-lease-id uint u0)
(define-data-var escrow-contract (optional principal) none)
(define-data-var activation-manager (optional principal) none)

(define-map leases
  uint
  {
    kit-id: uint,
    user: principal,
    provider: principal,
    total-amount: uint,
    paid-amount: uint,
    payment-interval: uint,
    start-block: uint,
    last-payment-block: uint,
    active: bool,
    completed: bool,
    activation-locked: bool
  }
)

(define-map kit-lease uint uint)
(define-map user-leases principal (list 200 uint))

(define-read-only (get-lease (lease-id uint))
  (map-get? leases lease-id)
)

(define-read-only (get-lease-by-kit (kit-id uint))
  (map-get? kit-lease kit-id)
)

(define-read-only (get-user-leases (user principal))
  (map-get? user-leases user)
)

(define-read-only (is-lease-active (lease-id uint))
  (match (map-get? leases lease-id)
    lease (and (get active lease) (not (get completed lease)))
    false
  )
)

(define-read-only (get-remaining-balance (lease-id uint))
  (match (map-get? leases lease-id)
    lease (if (get completed lease)
            u0
            (- (get total-amount lease) (get paid-amount lease)))
    u0
  )
)

(define-read-only (get-next-payment-due (lease-id uint))
  (match (map-get? leases lease-id)
    lease (let ((elapsed (- block-height (get last-payment-block lease))))
            (if (>= elapsed (get payment-interval lease))
              u0
              (- (get payment-interval lease) elapsed)))
    u0
  )
)

(define-private (validate-kit-ownership (kit-id uint) (owner principal))
  (let ((current-owner (contract-call? .KitNFT owner-of kit-id)))
    (ok (is-eq current-owner owner))
  )
)

(define-private (validate-payment-amount (lease-id uint) (amount uint))
  (match (map-get? leases lease-id)
    lease (let ((remaining (- (get total-amount lease) (get paid-amount lease))))
            (if (and (> amount u0) (<= amount remaining))
              (ok amount)
              (err ERR-INSUFFICIENT-PAYMENT)))
    (err ERR-LEASE-NOT-FOUND)
  )
)

(define-private (validate-payment-timing (lease-id uint))
  (match (map-get? leases lease-id)
    lease (let ((due (get-next-payment-due lease-id)))
            (if (or (get completed lease) (>= due u0))
              (ok true)
              (err ERR-PAYMENT-TOO-EARLY)))
    (err ERR-LEASE-NOT-FOUND)
  )
)

(define-public (initialize-contracts (escrow principal) (activation principal))
  (begin
    (asserts! (is-none (var-get escrow-contract)) (err ERR-UNAUTHORIZED))
    (var-set escrow-contract (some escrow))
    (var-set activation-manager (some activation))
    (ok true)
  )
)

(define-public (start-lease (kit-id uint) (total-amount uint) (interval uint))
  (let ((lease-id (var-get next-lease-id))
        (user tx-sender)
        (provider (unwrap-panic (contract-call? .KitNFT owner-of kit-id))))
    (try! (contract-call? .KitNFT transfer kit-id user (as-contract tx-sender)))
    (map-insert leases { lease-id: lease-id }
      {
        kit-id: kit-id,
        user: user,
        provider: provider,
        total-amount: total-amount,
        paid-amount: u0,
        payment-interval: interval,
        start-block: block-height,
        last-payment-block: block-height,
        active: true,
        completed: false,
        activation-locked: false
      }
    )
    (map-set kit-lease kit-id lease-id)
    (map-set user-leases user (unwrap-panic (as-max-len? (append (default-to (list) (map-get? user-leases user)) lease-id) u200)))
    (var-set next-lease-id (+ lease-id u1))
    (print { event: "lease-started", lease-id: lease-id, kit-id: kit-id })
    (ok lease-id)
  )
)

(define-public (make-payment (lease-id uint) (amount uint))
  (let ((lease (unwrap! (map-get? leases lease-id) (err ERR-LEASE-NOT-FOUND)))
        (user tx-sender))
    (asserts! (is-eq (get user lease) user) (err ERR-UNAUTHORIZED))
    (asserts! (get active lease) (err ERR-LEASE-INACTIVE))
    (asserts! (not (get completed lease)) (err ERR-LEASE-COMPLETED))
    (try! (validate-payment-amount lease-id amount))
    (try! (validate-payment-timing lease-id))
    (let ((escrow (unwrap! (var-get escrow-contract) (err ERR-ESCROW-NOT-SET)))
          (new-paid (+ (get paid-amount lease) amount))
          (is-complete (>= new-paid (get total-amount lease))))
      (try! (contract-call? .PaymentToken transfer amount user escrow none))
      (map-set leases lease-id
        (merge lease
          {
            paid-amount: (if is-complete (get total-amount lease) new-paid),
            last-payment-block: block-height,
            completed: is-complete
          }
        )
      )
      (if is-complete
        (try! (contract-call? .ActivationManager unlock-kit (get kit-id lease)))
        (ok true)
      )
      (print { event: "payment-made", lease-id: lease-id, amount: amount, total-paid: new-paid })
      (ok amount)
    )
  )
)

(define-public (terminate-lease (lease-id uint))
  (let ((lease (unwrap! (map-get? leases lease-id) (err ERR-LEASE-NOT-FOUND)))
        (user tx-sender))
    (asserts! (or (is-eq user (get user lease)) (is-eq user (get provider lease))) (err ERR-UNAUTHORIZED))
    (asserts! (get active lease) (err ERR-LEASE-INACTIVE))
    (map-set leases lease-id
      (merge lease
        {
          active: false,
          activation-locked: true
        }
      )
    )
    (try! (contract-call? .ActivationManager lock-kit (get kit-id lease)))
    (print { event: "lease-terminated", lease-id: lease-id })
    (ok true)
  )
)

(define-public (complete-lease (lease-id uint))
  (let ((lease (unwrap! (map-get? leases lease-id) (err ERR-LEASE-NOT-FOUND))))
    (asserts! (>= (get paid-amount lease) (get total-amount lease)) (err ERR-INSUFFICIENT-PAYMENT))
    (asserts! (not (get completed lease)) (err ERR-LEASE-COMPLETED))
    (map-set leases lease-id
      (merge lease
        {
          completed: true,
          active: false
        }
      )
    )
    (try! (contract-call? .KitNFT transfer (get kit-id lease) (get user lease) (as-contract tx-sender)))
    (print { event: "lease-completed", lease-id: lease-id })
    (ok true)
  )
)

(define-public (claim-refund (lease-id uint))
  (let ((lease (unwrap! (map-get? leases lease-id) (err ERR-LEASE-NOT-FOUND)))
        (user tx-sender))
    (asserts! (is-eq user (get user lease)) (err ERR-UNAUTHORIZED))
    (asserts! (not (get active lease)) (err ERR-LEASE-INACTIVE))
    (asserts! (< (get paid-amount lease) (get total-amount lease)) (err ERR-OVERPAYMENT))
    (let ((refund-amount (- (get paid-amount lease) (get total-amount lease)))
          (escrow (unwrap! (var-get escrow-contract) (err ERR-ESCROW-NOT-SET))))
      (try! (contract-call? .EscrowVault release-funds lease-id refund-amount user))
      (print { event: "refund-claimed", lease-id: lease-id, amount: refund-amount })
      (ok refund-amount)
    )
  )
)

(define-public (provider-withdraw (lease-id uint))
  (let ((lease (unwrap! (map-get? leases lease-id) (err ERR-LEASE-NOT-FOUND)))
        (provider tx-sender))
    (asserts! (is-eq provider (get provider lease)) (err ERR-PROVIDER-MISMATCH))
    (asserts! (get completed lease) (err ERR-LEASE-INACTIVE))
    (let ((earned (get paid-amount lease))
          (escrow (unwrap! (var-get escrow-contract) (err ERR-ESCROW-NOT-SET))))
      (try! (contract-call? .EscrowVault release-to-provider lease-id earned provider))
      (print { event: "provider-withdrawn", lease-id: lease-id, amount: earned })
      (ok earned)
    )
  )
)