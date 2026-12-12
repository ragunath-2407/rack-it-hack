export interface User {
  id: number;
  full_name: string;
  email: string;
  role: string;
  organization: string;
  warning_threshold: number;
  critical_threshold: number;
  email_notifications: boolean;
  in_app_notifications: boolean;
  is_demo: boolean;
}

export interface Machine {
  id: number;
  machine_code: string;
  name: string;
  machine_type: string;
  location: string;
  installation_date: string;
  health_status: 'Healthy' | 'Warning' | 'Critical';
  latest_risk_score: number;
  baseline_temp: number;
  baseline_vibration: number;
  baseline_pressure: number;
  baseline_rpm: number;
  baseline_current: number;
  last_reading_at: string | null;
  is_demo: boolean | number;
}

export interface SensorReading {
  id: number;
  machine_id: number;
  machine_code?: string;
  machine_name?: string;
  temperature: number;
  vibration: number;
  pressure: number;
  rpm: number;
  current: number;
  operating_hours: number;
  data_source: 'simulation' | 'manual' | 'csv_upload';
  was_imputed: boolean | number;
  recorded_at: string;
}

export interface ContributingFactor {
  feature: string;
  label: string;
  value: number;
  baseline: number;
  z_score: number;
  impact_pct: number;
  direction: 'elevated' | 'dropped' | 'nominal';
}

export interface PredictionRecord {
  id: number;
  machine_id: number;
  machine_code?: string;
  machine_name?: string;
  model_version: string;
  anomaly_score: number;
  is_anomaly: boolean;
  supervised_probability: number | null;
  risk_score: number;
  risk_category: 'Low Risk' | 'Medium Risk' | 'High Risk' | 'Critical Risk';
  confidence_note: string;
  contributing_factors: ContributingFactor[];
  recommended_action: string;
  explanation: string;
  data_source?: string;
  predicted_at: string;
}

export interface AlertRecord {
  id: number;
  alert_code: string;
  machine_id: number;
  machine_code: string;
  machine_name: string;
  location?: string;
  prediction_id: number | null;
  alert_type: string;
  risk_score: number;
  severity: 'Warning' | 'High' | 'Critical';
  description: string;
  suggested_action: string;
  status: 'New' | 'Acknowledged' | 'Resolved' | 'False Alarm';
  acknowledged_by: string | null;
  created_at: string;
  updated_at?: string;
}

export interface FeedbackRecord {
  id: number;
  machine_id: number;
  machine_code: string;
  machine_name: string;
  prediction_id: number | null;
  alert_id: number | null;
  outcome: 'actual_failure' | 'false_alarm' | 'no_failure';
  notes: string;
  used_in_training: boolean;
  submitted_by?: string;
  created_at: string;
}

export interface ModelVersionRecord {
  id: number;
  version_tag: string;
  algorithm: string;
  is_active: boolean;
  training_samples: number;
  accuracy: number | null;
  precision_score: number | null;
  recall_score: number | null;
  f1_score: number | null;
  notes?: string;
  created_at: string;
}

export interface TrainingHistoryRecord {
  id: number;
  previous_version: string | null;
  candidate_version: string;
  samples_used: number;
  confirmed_failures: number;
  false_alarms: number;
  previous_f1: number | null;
  candidate_f1: number | null;
  candidate_accuracy: number | null;
  candidate_precision: number | null;
  candidate_recall: number | null;
  deployed: boolean;
  decision_reason: string;
  trained_at: string;
}
