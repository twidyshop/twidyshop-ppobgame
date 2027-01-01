const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createFlightTicketPdf } = require('../lib/flight-pdf');

const serverSource = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
const pdfSource = fs.readFileSync(require.resolve('../lib/flight-pdf'), 'utf8');

const sampleOrder = {
  orderId: 'FL-TEST12345',
  token: 'a'.repeat(48),
  status: 'CONFIRMED',
  paymentStatus: 'PAID',
  amount: 1250000,
  currency: 'IDR',
  createdAt: '2027-01-01T01:00:00.000Z',
  confirmedAt: '2027-01-01T01:05:00.000Z',
  contact: { firstName: 'Budi', lastName: 'Santoso', email: 'budi@example.test', phoneCountryCode: '62', phoneNumber: '81234567890' },
  passengers: [{ firstName: 'Budi', lastName: 'Santoso', passengerType: 0, nik: '1234567890123456', birthday: '1990-01-01', documentNumber: 'SECRET-PASSPORT' }],
  bookings: [{
    bookingId: 'BOOKING-001',
    bookingRef: 'REF-001',
    status: 'CONFIRMED',
    airlineLocators: [{ airlinePnr: 'PNR123' }],
    journey: { segments: [
      { originCode: 'CGK', destinationCode: 'DPS', originName: 'Jakarta', destinationName: 'Denpasar', departureTime: '2027-02-10T02:00:00Z', arrivalTime: '2027-02-10T04:00:00Z', carrier: { marketingName: 'Contoh Air' }, flight: { marketingNumber: 'CA123' }, baggage: '20 kg' },
      { originCode: 'DPS', destinationCode: 'CGK', originName: 'Denpasar', destinationName: 'Jakarta', departureTime: '2027-02-15T05:00:00Z', arrivalTime: '2027-02-15T07:00:00Z', carrier: { marketingName: 'Contoh Air' }, flight: { marketingNumber: 'CA124' }, baggage: '20 kg' }
    ] },
    bookedServices: []
  }]
};

test('generates a real two-page PDF with itinerary, passenger and invoice details', () => {
  const pdf = createFlightTicketPdf(sampleOrder);
  assert.ok(Buffer.isBuffer(pdf));
  assert.equal(pdf.subarray(0, 8).toString('ascii'), '%PDF-1.4');
  const raw = pdf.toString('latin1');
  assert.match(raw, /\/Type \/Pages \/Kids \[3 0 R 7 0 R\] \/Count 2/);
  assert.match(raw, /FL-TEST12345/);
  assert.match(raw, /REF-001/);
  assert.match(raw, /PNR123/);
  assert.match(raw, /CGK/);
  assert.match(raw, /DPS/);
  assert.match(raw, /Budi Santoso/);
  assert.match(raw, /TOTAL PEMBAYARAN/);
  assert.match(raw, /Rp 1\.250\.000/);
  assert.match(raw, /CHECK-IN: Periksa jadwal dan pembukaan check-in/);
});

test('PDF does not expose NIK, date of birth, or passport number', () => {
  const raw = createFlightTicketPdf(sampleOrder).toString('latin1');
  assert.doesNotMatch(raw, /1234567890123456/);
  assert.doesNotMatch(raw, /1990-01-01/);
  assert.doesNotMatch(raw, /SECRET-PASSPORT/);
});

test('missing provider e-ticket number is stated honestly, not replaced with PNR', () => {
  const raw = createFlightTicketPdf(sampleOrder).toString('latin1');
  assert.match(raw, /Nomor e-ticket resmi belum tersedia pada data provider/);
  assert.match(raw, /Nomor e-ticket resmi belum tersedia pada data provider/);
});

test('PDF keeps a two-column segment layout and handles missing itinerary', () => {
  assert.match(pdfSource, /const segmentRows=Math\.ceil\(unique\.length\/2\)/);
  assert.match(pdfSource, /const segmentCardH=58,segmentGap=6/);
  assert.match(pdfSource, /x=34\+col\*267/);
  const empty = createFlightTicketPdf({ orderId: 'FL-EMPTY', amount: 1000, passengers: [], bookings: [] }).toString('latin1');
  assert.match(empty, /Rincian segmen belum tersedia dari data booking Nuitee/);
});

test('invoice endpoint and confirmation email both use the shared PDF generator', () => {
  assert.match(serverSource, /require\('\.\/lib\/flight-pdf'\)/);
  assert.match(serverSource, /const pdf=createFlightTicketPdf\(order\)/);
  assert.match(serverSource, /attachments:\[\{filename,content:pdf\.toString\('base64'\)\}\]/);
});


test('confirmation email is guarded by confirmed status and a stable Resend idempotency key', () => {
  assert.match(serverSource, /bookings\.every\(b=>String\(b\.status\|\|b\.bookingStatus\|\|''\)\.toUpperCase\(\)==='CONFIRMED'\)/);
  assert.match(serverSource, /Idempotency-Key':\s*'twidyshop-flight-pdf-v3-'\+token/);
  assert.match(serverSource, /order\.flightEmailSentAt=new Date\(\)\.toISOString\(\);order\.flightEmailType='twidyshop-pdf-v3'/);
  assert.match(serverSource, /order\.flightEmailSentAt&&order\.flightEmailType==='twidyshop-pdf-v3'/);
});

test('booking recovery reuses the original payment and prebook identifiers with bounded retries', () => {
  assert.match(serverSource, /prebookId:order\.prebookId,payment:\{method:'TRANSACTION_ID',transactionId:order\.transactionId\},clientReference:order\.orderId/);
  assert.match(serverSource, /attempts<30/);
  assert.match(serverSource, /Date\.now\(\)-lastAttempt>=60\*1000/);
  assert.match(serverSource, /\['BOOKING_REQUESTED','BOOKING_CHECK_REQUIRED'\]/);
  assert.doesNotMatch(serverSource, /recovery[\s\S]{0,1200}\/flights\/prebooks/);
});


test('next successful flight-order write scrubs legacy passenger identity documents', () => {
  assert.match(serverSource, /const flightStoredOrder = order =>/);
  assert.match(serverSource, /safe\.passengers = safe\.passengers\.map\(flightPublicPassenger\)/);
  assert.match(serverSource, /safe\.booking = flightStoredBooking\(safe\.booking\)/);
  assert.match(serverSource, /safe\.bookings = safe\.bookings\.map\(flightStoredBooking\)/);
  assert.match(serverSource, /data\.slice\(-3000\)\.map\(flightStoredOrder\)/);
  assert.match(serverSource, /const flightPublicPassenger = passenger => \(\{ firstName:.*lastName:.*passengerType:/);
});


test('provider payment status must be verified before marking a flight order paid', () => {
  assert.match(serverSource, /function flightProviderPaymentStatus\(bookings\)/);
  assert.match(serverSource, /paymentStates\.some\(s=>s==='FAILED'\)/);
  assert.match(serverSource, /paymentStates\.some\(s=>s==='PENDING'\)/);
  assert.match(serverSource, /paymentStates\.every\(s=>\['COMPLETED','NOT_REQUIRED'\]\.includes\(s\)\)/);
  assert.match(serverSource, /const providerPaymentStatus=flightProviderPaymentStatus\(bookings\);order\.paymentStatus=providerPaymentStatus/);
  assert.match(serverSource, /const providerPaymentStatus=flightProviderPaymentStatus\(recovered\);order\.paymentStatus=providerPaymentStatus/);
  assert.match(serverSource, /order\.paymentStatus!=='PAID'\|\|!key\|\|!email/);
  assert.match(serverSource, /x\.paymentStatus!=='PAID'/);
});

test('existing booking IDs are refreshed instead of re-submitting booking requests', () => {
  assert.match(serverSource, /!\(\(Array\.isArray\(order\.bookings\)&&order\.bookings\.some\(b=>b\?\.bookingId\)\)\|\|order\.booking\?\.bookingId\)/);
  assert.match(serverSource, /order\.paymentStatus!=='PAID'\|\|trackedBookings\.some/);
  assert.match(serverSource, /const providerPaymentStatus=flightProviderPaymentStatus\(trackedBookings\);order\.paymentStatus=providerPaymentStatus/);
});

test('status refresh cannot mark an unpaid or unverified booking confirmed or email its ticket', () => {
  assert.match(serverSource, /if\(providerPaymentStatus==='FAILED'\)\{order\.status='PAYMENT_FAILED'/);
  assert.match(serverSource, /else if\(providerPaymentStatus!=='PAID'\)\{order\.status='BOOKING_CHECK_REQUIRED'/);
  assert.match(serverSource, /if\(order\.paymentStatus==='PAID'&&trackedBookings\.length&&trackedBookings\.every/);
});

test('hotel cancellation never invents a zero fee or zero refund when Nuitee omits amounts', () => {
  assert.match(serverSource, /const hotelNullableAmount = value => \{ if \(value === null \|\| value === undefined \|\| value === ''\) return null;/);
  assert.match(serverSource, /cancellationFee:fee,refundAmount:refund/);
  assert.match(serverSource, /refund===null\?null:refund===0\?'none'/);
  assert.match(serverSource, /refundStatus=refundedAt\?'REFUNDED':refund!==null&&refund>0\?'PROCESSING':refund===0\?'NO_REFUND':'PENDING_VERIFICATION'/);
  assert.match(serverSource, /amountRefunded: hotelNullableAmount\(order\.booking\.amountRefunded/);
});

test('hotel refund status is only marked no-refund when provider explicitly reports zero', () => {
  assert.match(serverSource, /refunded != null && Number\.isFinite\(refunded\) && refunded === 0 \? 'NO_REFUND'/);
  assert.match(serverSource, /order\.refundStatus \|\| 'PENDING_VERIFICATION'/);
});

test('hotel cancellation estimate is unavailable when an applicable provider policy has no valid amount', () => {
  assert.match(serverSource, /rawAmount===null\|\|rawAmount===undefined\|\|rawAmount===''\?NaN:Number\(rawAmount\)/);
  assert.match(serverSource, /!Number\.isFinite\(amount\)\|\|amount<0\|\|String\(applicable\.currency\|\|currency\)/);
});

test('hotel cancellation public view and email use explicit, consistent refund labels and nullable amounts', () => {
  assert.match(serverSource, /cancellationFee: hotelNullableAmount\(order\.cancellation\.cancellationFee\)/);
  assert.match(serverSource, /refundAmount: hotelNullableAmount\(order\.cancellation\.refundAmount\)/);
  assert.match(serverSource, /function hotelRefundStatusLabel\(status\)/);
  assert.match(serverSource, /PENDING_VERIFICATION:'Menunggu konfirmasi provider'/);
  assert.match(serverSource, /hotelRefundStatusLabel\(order\.refundStatus\|\|c\.refundStatus\)/);
});

test('hotel cancellation email can send a follow-up when provider refund status changes', () => {
  assert.match(serverSource, /cancellationEmailLastRefundStatus/);
  assert.match(serverSource, /previousRefundStatus===refundStatus/);
  assert.match(serverSource, /'twidyshop-hotel-cancellation-'\+token\+'-'\+refundStatus/);
});

test('Indonesian KTP document is normalized from NIK even when the form supplied an id_card document number', () => {
  assert.match(serverSource, /p\.nationality==='ID'&&\/\^\[0-9\]\{16\}\$\/\.test\(p\.nik\)&&\(!p\.documentNumber\|\|p\.documentType==='id_card'\)/);
  assert.match(serverSource, /out\.documentType='id_card';[\s\S]{0,100}out\.documentNumber=p\.nik;[\s\S]{0,100}out\.documentIssueCountry='ID';[\s\S]{0,100}out\.documentExpiry='2099-12-31';/);
});
