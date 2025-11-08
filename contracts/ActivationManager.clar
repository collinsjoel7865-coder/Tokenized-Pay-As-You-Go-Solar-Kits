;; ActivationManager.clar

(define-constant ERR-UNAUTHORIZED u300)
(define-constant ERR-KIT-NOT-FOUND u301)
(define-constant ERR-ALREADY-ACTIVE u302)
(define-constant ERR-ALREADY-LOCKED u303)
(define-constant ERR-INVALID-STATUS u304)
(define-constant ERR-LEASE-MISMATCH u305)
(define-constant ERR-ORACLE-NOT-SET u306)

(define-data-var leasing-contract principal tx-sender)
(define-data-var oracle-contract (optional principal) none)

(define-map kit-status
  uint
  {
    active: bool,
    last-updated: uint,
    lease-id: (optional uint),
    locked-by: (optional principal)
  }
)

(define-map lease-kit uint uint)

(define-read-only (get-kit-status (kit-id uint))
  (map-get? kit-status kit-id)
)

(define-read-only (is-kit-active (kit-id uint))
  (match (map-get? kit-status kit-id)
    status (get active status)
    false
  )
)

(define-read-only (get-kit-lease (kit-id uint))
  (map-get? lease-kit kit-id)
)

(define-private (is-leasing-contract)
  (is-eq tx-sender (var-get leasing-contract))
)

(define-private (is-oracle)
  (match (var-get oracle-contract)
    oracle (is-eq tx-sender oracle)
    false
  )
)

(define-public (initialize-oracle (oracle principal))
  (begin
    (asserts! (is-leasing-contract) (err ERR-UNAUTHORIZED))
    (asserts! (is-none (var-get oracle-contract)) (err ERR-UNAUTHORIZED))
    (var-set oracle-contract (some oracle))
    (ok true)
  )
)

(define-public (register-kit (kit-id uint) (lease-id uint))
  (begin
    (asserts! (is-leasing-contract) (err ERR-UNAUTHORIZED))
    (asserts! (is-none (map-get? kit-status kit-id)) (err ERR-ALREADY-ACTIVE))
    (map-set kit-status kit-id
      {
        active: true,
        last-updated: block-height,
        lease-id: (some lease-id),
        locked-by: none
      }
    )
    (map-set lease-kit lease-id kit-id)
    (print { event: "kit-registered", kit-id: kit-id, lease-id: lease-id })
    (ok true)
  )
)

(define-public (lock-kit (kit-id uint))
  (let ((status (unwrap! (map-get? kit-status kit-id) (err ERR-KIT-NOT-FOUND))))
    (asserts! (or (is-leasing-contract) (is-oracle)) (err ERR-UNAUTHORIZED))
    (asserts! (get active status) (err ERR-ALREADY-LOCKED))
    (map-set kit-status kit-id
      (merge status
        {
          active: false,
          last-updated: block-height,
          locked-by: (some tx-sender)
        }
      )
    )
    (print { event: "kit-locked", kit-id: kit-id, by: tx-sender })
    (ok true)
  )
)

(define-public (unlock-kit (kit-id uint))
  (let ((status (unwrap! (map-get? kit-status kit-id) (err ERR-KIT-NOT-FOUND))))
    (asserts! (or (is-leasing-contract) (is-oracle)) (err ERR-UNAUTHORIZED))
    (asserts! (not (get active status)) (err ERR-ALREADY-ACTIVE))
    (map-set kit-status kit-id
      (merge status
        {
          active: true,
          last-updated: block-height,
          locked-by: none
        }
      )
    )
    (print { event: "kit-unlocked", kit-id: kit-id, by: tx-sender })
    (ok true)
  )
)

(define-public (force-status (kit-id uint) (active bool))
  (let ((status (unwrap! (map-get? kit-status kit-id) (err ERR-KIT-NOT-FOUND))))
    (asserts! (is-oracle) (err ERR-UNAUTHORIZED))
    (map-set kit-status kit-id
      (merge status
        {
          active: active,
          last-updated: block-height,
          locked-by: (if active none (some tx-sender))
        }
      )
    )
    (print { event: "kit-force-status", kit-id: kit-id, active: active })
    (ok true)
  )
)

(define-public (report-fault (kit-id uint))
  (begin
    (asserts! (is-oracle) (err ERR-UNAUTHORIZED))
    (try! (lock-kit kit-id))
    (ok true)
  )
)

(define-public (update-leasing-contract (new-contract principal))
  (begin
    (asserts! (is-eq tx-sender (var-get leasing-contract)) (err ERR-UNAUTHORIZED))
    (var-set leasing-contract new-contract)
    (ok true)
  )
)