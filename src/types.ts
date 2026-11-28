export type UserRole = 'superadmin' | 'admin' | 'staff' | 'viewer' | 'investor' | 'member';

export interface AuthUser {
  id: number;
  email: string;
  username: string;
  phone: string;
  role: UserRole;
  fullName: string;
  photoUrl: string;
  permissions?: Record<string, boolean>;
}

export interface LoanRecord {
  id: number;
  member_id: number;
  loan_code: string;
  principal_amount: number;
  interest_rate: number;
  total_payable: number;
  installment_amount: number;
  total_installments: number;
  paid_installments: number;
  paid_amount: number;
  frequency: 'weekly' | 'monthly' | 'daily';
  start_date: string;
  next_due_date: string;
  status: 'active' | 'closed' | 'overdue';
  purpose: string;
  guarantor_name?: string;
  guarantor_phone?: string;
  notes?: string;
}

export interface InstallmentRecord {
  id: number;
  loan_id: number;
  member_id: number;
  installment_no: number;
  amount: number;
  paid_at: string;
  payment_method: 'cash' | 'bkash' | 'nagad' | 'rocket' | 'bank' | 'bangla_qr';
  trx_id: string;
  collected_by: string;
  receipt_no: string;
  notes: string;
  loan_code?: string;
  member_name?: string;
  member_no?: string;
  member_phone?: string;
  member_photo?: string;
}

export interface MemberRecord {
  id: number;
  member_no: string;
  name: string;
  father_or_husband: string;
  phone: string;
  email: string;
  nid: string;
  address: string;
  occupation: string;
  photo_url: string;
  status: 'active' | 'completed' | 'overdue';
  joined_at: string;
  loans?: LoanRecord[];
  recentInstallments?: InstallmentRecord[];
}

export interface PaymentRequestRecord {
  id: number;
  member_id: number;
  loan_id: number;
  amount: number;
  method: string;
  sender_phone: string;
  trx_id: string;
  notes: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string;
  reviewed_at: string;
  created_at: string;
  member_name?: string;
  member_no?: string;
  member_phone?: string;
  loan_code?: string;
}

export interface InvestorTransaction {
  id: number;
  investor_id: number;
  tx_type: 'deposit' | 'savings' | 'profit' | 'withdrawal';
  amount: number;
  note: string;
  tx_date: string;
  recorded_by: string;
}

export interface InvestorRecord {
  id: number;
  user_id: number | null;
  investor_code: string;
  full_name: string;
  father_name?: string;
  nid?: string;
  username: string;
  phone: string;
  email: string;
  photo_url: string;
  initial_capital?: number;
  monthly_savings?: number;
  invested_amount: number;
  share_percent: number;
  total_profit_earned: number;
  profit_withdrawn: number;
  joined_at: string;
  status: string;
  hasPassword?: boolean;
  transactions?: InvestorTransaction[];
}

export interface OtherLedgerEntry {
  id: number;
  entry_type: 'income' | 'expense';
  serial_no: number;
  entry_month: string;
  description: string;
  amount: number;
}

export interface FounderSavingRow {
  id?: number;
  month: string;
  faysal: number;
  noman: number;
  tajul: number;
  ikbal: number;
  mikail: number;
}

export interface AuditLogRecord {
  id: number;
  actor_email: string;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: string;
  before_json: string;
  after_json: string;
  created_at: string;
}

export interface TeamUserRecord {
  id: number;
  email: string | null;
  username: string | null;
  phone: string | null;
  full_name: string;
  role: UserRole;
  photo_url: string;
  permissions_json: string;
  is_active: number;
  created_at: string;
}

export interface HeroSlide {
  id: string;
  title: string;
  subtitle: string;
  location: string;
  imageUrl: string;
}

export interface ProgramItem {
  code: string;
  title: string;
  summary: string;
  highlight: string;
  imageUrl: string;
}

export interface AboutPillar {
  title: string;
  description: string;
}

export interface SiteContent {
  siteTitle: string;
  motto: string;
  heroBreadcrumb: string;
  heroSlides: HeroSlide[];
  about: {
    kicker: string;
    title: string;
    description: string;
    vision: string;
    established: string;
    imageUrl: string;
    pillars: AboutPillar[];
  };
  whatWeDo: {
    kicker: string;
    title: string;
    subtitle: string;
    programs: ProgramItem[];
  };
  whereWeWork: {
    kicker: string;
    title: string;
    description: string;
    imageUrl: string;
    regions: string[];
  };
  contact: {
    kicker: string;
    title: string;
    description: string;
    address: string;
    phone: string;
    whatsapp: string;
    email: string;
    hours: string;
    bkashMerchant: string;
    nagadMerchant: string;
    rocketMerchant?: string;
    bankDetails?: string;
    banglaQrMerchant?: string;
    banglaQrImageUrl?: string;
  };
}
