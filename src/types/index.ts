export interface Report {
  id?: string;
  userId: string;
  originalText: string;
  aiDescription: string;
  mediaUrl?: string;
  urgency: 'Low' | 'Medium' | 'High';
  status: 'Pending' | 'Processed' | 'Resolved';
  createdAt: any; // Firestore Timestamp
}

export interface AIReportAnalysis {
  formalDescription: string;
  urgency: 'Low' | 'Medium' | 'High';
  recommendedAction: string;
}
