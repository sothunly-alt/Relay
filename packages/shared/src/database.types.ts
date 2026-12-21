import type {
  CommentStatus,
  DeliveryStatus,
  FileKind,
  JobState,
  ReviewDecision,
  UploadState,
  VideoStatus,
} from './enums.js';

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Relationship = {
  foreignKeyName: string;
  columns: string[];
  isOneToOne: boolean;
  referencedRelation: string;
  referencedColumns: string[];
};

export interface Database {
  public: {
    Tables: {
      users: {
        Row: {
          id: string;
          full_name: string | null;
          email: string | null;
          telegram_username: string | null;
          telegram_user_id: number | null;
          created_at: string;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          email?: string | null;
          telegram_username?: string | null;
          telegram_user_id?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string | null;
          email?: string | null;
          telegram_username?: string | null;
          telegram_user_id?: number | null;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      signup_requests: {
        Row: {
          id: string;
          code: string;
          email: string;
          full_name: string;
          password: string;
          telegram_username: string;
          telegram_user_id: number | null;
          expires_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          email: string;
          full_name: string;
          password: string;
          telegram_username: string;
          telegram_user_id?: number | null;
          expires_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          email?: string;
          full_name?: string;
          password?: string;
          telegram_username?: string;
          telegram_user_id?: number | null;
          expires_at?: string;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      roles: {
        Row: { id: string; name: string; description: string | null; created_at: string };
        Insert: { id?: string; name: string; description?: string | null; created_at?: string };
        Update: { id?: string; name?: string; description?: string | null; created_at?: string };
        Relationships: Relationship[];
      };
      user_roles: {
        Row: { id: string; user_id: string; project_id: string; role_id: string; created_at: string };
        Insert: { id?: string; user_id: string; project_id: string; role_id: string; created_at?: string };
        Update: { id?: string; user_id?: string; project_id?: string; role_id?: string; created_at?: string };
        Relationships: Relationship[];
      };
      projects: {
        Row: { id: string; name: string; color: string; created_by: string | null; created_at: string };
        Insert: { id?: string; name: string; color?: string; created_by?: string | null; created_at?: string };
        Update: { id?: string; name?: string; color?: string; created_by?: string | null; created_at?: string };
        Relationships: Relationship[];
      };
      project_invites: {
        Row: {
          id: string;
          project_id: string;
          role_id: string;
          token: string | null;
          email: string | null;
          created_by: string | null;
          expires_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          role_id: string;
          token?: string | null;
          email?: string | null;
          created_by?: string | null;
          expires_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          role_id?: string;
          token?: string | null;
          email?: string | null;
          created_by?: string | null;
          expires_at?: string;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      project_telegram_settings: {
        Row: { id: string; project_id: string; chat_id: string; updated_at: string; created_at: string };
        Insert: { id?: string; project_id: string; chat_id: string; updated_at?: string; created_at?: string };
        Update: { id?: string; project_id?: string; chat_id?: string; updated_at?: string; created_at?: string };
        Relationships: Relationship[];
      };
      review_batches: {
        Row: {
          id: string;
          project_id: string;
          title: string;
          created_by: string;
          sent_for_review_at: string | null;
          deleted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          title: string;
          created_by: string;
          sent_for_review_at?: string | null;
          deleted_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          title?: string;
          created_by?: string;
          sent_for_review_at?: string | null;
          deleted_at?: string | null;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      videos: {
        Row: {
          id: string;
          batch_id: string;
          title: string;
          position: number;
          status: VideoStatus;
          created_by: string;
          deleted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          batch_id: string;
          title: string;
          position: number;
          status?: VideoStatus;
          created_by: string;
          deleted_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          batch_id?: string;
          title?: string;
          position?: number;
          status?: VideoStatus;
          created_by?: string;
          deleted_at?: string | null;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      video_versions: {
        Row: {
          id: string;
          video_id: string;
          version_num: number;
          uploaded_by: string;
          note_to_reviewer: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          video_id: string;
          version_num: number;
          uploaded_by: string;
          note_to_reviewer?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          video_id?: string;
          version_num?: number;
          uploaded_by?: string;
          note_to_reviewer?: string | null;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      video_uploads: {
        Row: {
          id: string;
          version_id: string;
          upload_id: string | null;
          state: UploadState;
          progress_pct: number;
          error: string | null;
          updated_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          version_id: string;
          upload_id?: string | null;
          state?: UploadState;
          progress_pct?: number;
          error?: string | null;
          updated_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          version_id?: string;
          upload_id?: string | null;
          state?: UploadState;
          progress_pct?: number;
          error?: string | null;
          updated_at?: string;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      video_files: {
        Row: {
          id: string;
          version_id: string;
          kind: FileKind;
          storage_key: string;
          size_bytes: number | null;
          mime_type: string | null;
          duration_ms: number | null;
          width: number | null;
          height: number | null;
          fps: number | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          version_id: string;
          kind: FileKind;
          storage_key: string;
          size_bytes?: number | null;
          mime_type?: string | null;
          duration_ms?: number | null;
          width?: number | null;
          height?: number | null;
          fps?: number | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          version_id?: string;
          kind?: FileKind;
          storage_key?: string;
          size_bytes?: number | null;
          mime_type?: string | null;
          duration_ms?: number | null;
          width?: number | null;
          height?: number | null;
          fps?: number | null;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      subtitles: {
        Row: {
          id: string;
          version_id: string;
          lang: string;
          storage_key: string;
          original_format: string;
          uploaded_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          version_id: string;
          lang: string;
          storage_key: string;
          original_format: string;
          uploaded_by: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          version_id?: string;
          lang?: string;
          storage_key?: string;
          original_format?: string;
          uploaded_by?: string;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      comments: {
        Row: {
          id: string;
          version_id: string;
          author_id: string;
          body: string;
          timestamp_ms: number | null;
          carried_from_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          version_id: string;
          author_id: string;
          body: string;
          timestamp_ms?: number | null;
          carried_from_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          version_id?: string;
          author_id?: string;
          body?: string;
          timestamp_ms?: number | null;
          carried_from_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: Relationship[];
      };
      comment_replies: {
        Row: { id: string; comment_id: string; author_id: string; body: string; created_at: string };
        Insert: { id?: string; comment_id: string; author_id: string; body: string; created_at?: string };
        Update: { id?: string; comment_id?: string; author_id?: string; body?: string; created_at?: string };
        Relationships: Relationship[];
      };
      comment_status_changes: {
        Row: {
          id: string;
          comment_id: string;
          status: CommentStatus;
          changed_by: string;
          changed_at: string;
        };
        Insert: {
          id?: string;
          comment_id: string;
          status: CommentStatus;
          changed_by: string;
          changed_at?: string;
        };
        Update: {
          id?: string;
          comment_id?: string;
          status?: CommentStatus;
          changed_by?: string;
          changed_at?: string;
        };
        Relationships: Relationship[];
      };
      review_decisions: {
        Row: {
          id: string;
          version_id: string;
          reviewer_id: string;
          decision: ReviewDecision;
          message: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          version_id: string;
          reviewer_id: string;
          decision: ReviewDecision;
          message?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          version_id?: string;
          reviewer_id?: string;
          decision?: ReviewDecision;
          message?: string | null;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      notification_types: {
        Row: { id: string; name: string; message_template: string; created_at: string };
        Insert: { id?: string; name: string; message_template: string; created_at?: string };
        Update: { id?: string; name?: string; message_template?: string; created_at?: string };
        Relationships: Relationship[];
      };
      notification_preferences: {
        Row: { id: string; project_id: string; type_id: string; enabled: boolean; created_at: string };
        Insert: { id?: string; project_id: string; type_id: string; enabled?: boolean; created_at?: string };
        Update: { id?: string; project_id?: string; type_id?: string; enabled?: boolean; created_at?: string };
        Relationships: Relationship[];
      };
      notifications: {
        Row: {
          id: string;
          project_id: string;
          type_id: string;
          batch_id: string | null;
          video_id: string | null;
          payload: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          type_id: string;
          batch_id?: string | null;
          video_id?: string | null;
          payload?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          project_id?: string;
          type_id?: string;
          batch_id?: string | null;
          video_id?: string | null;
          payload?: Json;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      notification_deliveries: {
        Row: {
          id: string;
          notification_id: string;
          chat_id: string;
          status: DeliveryStatus;
          send_after: string;
          sent_at: string | null;
          error: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          notification_id: string;
          chat_id: string;
          status?: DeliveryStatus;
          send_after?: string;
          sent_at?: string | null;
          error?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          notification_id?: string;
          chat_id?: string;
          status?: DeliveryStatus;
          send_after?: string;
          sent_at?: string | null;
          error?: string | null;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      processing_jobs: {
        Row: {
          id: string;
          version_id: string;
          state: JobState;
          attempts: number;
          run_after: string;
          locked_at: string | null;
          locked_by: string | null;
          last_error: string | null;
          finished_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          version_id: string;
          state?: JobState;
          attempts?: number;
          run_after?: string;
          locked_at?: string | null;
          locked_by?: string | null;
          last_error?: string | null;
          finished_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          version_id?: string;
          state?: JobState;
          attempts?: number;
          run_after?: string;
          locked_at?: string | null;
          locked_by?: string | null;
          last_error?: string | null;
          finished_at?: string | null;
          created_at?: string;
        };
        Relationships: Relationship[];
      };
      converter_status: {
        Row: { converter_id: string; last_seen_at: string; current_job_id: string | null };
        Insert: { converter_id: string; last_seen_at?: string; current_job_id?: string | null };
        Update: { converter_id?: string; last_seen_at?: string; current_job_id?: string | null };
        Relationships: Relationship[];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      create_comment: {
        Args: {
          p_version_id: string;
          p_author_id: string;
          p_body: string;
          p_timestamp_ms: number | null;
        };
        Returns: Database['public']['Tables']['comments']['Row'];
      };
      create_reply: {
        Args: { p_comment_id: string; p_author_id: string; p_body: string };
        Returns: Database['public']['Tables']['comment_replies']['Row'];
      };
      set_comment_status: {
        Args: { p_comment_id: string; p_user_id: string; p_status: CommentStatus };
        Returns: Database['public']['Tables']['comment_status_changes']['Row'];
      };
      apply_review_decision: {
        Args: {
          p_video_id: string;
          p_version_id: string;
          p_reviewer_id: string;
          p_decision: ReviewDecision;
          p_message: string | null;
        };
        Returns: Database['public']['Tables']['videos']['Row'];
      };
      send_batch_for_review: {
        Args: { p_batch_id: string };
        Returns: Database['public']['Tables']['review_batches']['Row'];
      };
      enqueue_transcode_job: {
        Args: { p_version_id: string };
        Returns: undefined;
      };
      claim_job: {
        Args: { p_worker: string; p_limit: number; p_max_attempts: number };
        Returns: Database['public']['Tables']['processing_jobs']['Row'][];
      };
      touch_converter: {
        Args: { p_converter_id: string; p_current_job_id: string | null };
        Returns: undefined;
      };
      claim_notification_deliveries: {
        Args: { p_limit: number };
        Returns: Database['public']['Tables']['notification_deliveries']['Row'][];
      };
      create_project: {
        Args: {
          p_user_id: string;
          p_name: string;
          p_color: string;
          p_invite_role: string;
          p_emails: string[];
        };
        Returns: { projectId: string; inviteToken: string };
      };
      accept_invite: {
        Args: { p_token: string; p_user_id: string };
        Returns: string;
      };
    };
    Enums: {
      video_status: VideoStatus;
      upload_state: UploadState;
      file_kind: FileKind;
      review_decision: ReviewDecision;
      job_state: JobState;
      comment_status: CommentStatus;
      delivery_status: DeliveryStatus;
    };
    CompositeTypes: { [_ in never]: never };
  };
}

export type PublicSchema = Database['public'];
export type Tables<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Row'];
export type TablesInsert<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Insert'];
export type TablesUpdate<T extends keyof PublicSchema['Tables']> = PublicSchema['Tables'][T]['Update'];

export type UserRow = Tables<'users'>;
export type RoleRow = Tables<'roles'>;
export type UserRoleRow = Tables<'user_roles'>;
export type ProjectRow = Tables<'projects'>;
export type ProjectInviteRow = Tables<'project_invites'>;
export type ProjectTelegramSettingsRow = Tables<'project_telegram_settings'>;
export type ReviewBatchRow = Tables<'review_batches'>;
export type VideoRow = Tables<'videos'>;
export type VideoVersionRow = Tables<'video_versions'>;
export type VideoUploadRow = Tables<'video_uploads'>;
export type VideoFileRow = Tables<'video_files'>;
export type SubtitleRow = Tables<'subtitles'>;
export type CommentRow = Tables<'comments'>;
export type CommentReplyRow = Tables<'comment_replies'>;
export type CommentStatusChangeRow = Tables<'comment_status_changes'>;
export type ReviewDecisionRow = Tables<'review_decisions'>;
export type NotificationTypeRow = Tables<'notification_types'>;
export type NotificationPreferenceRow = Tables<'notification_preferences'>;
export type NotificationRow = Tables<'notifications'>;
export type NotificationDeliveryRow = Tables<'notification_deliveries'>;
export type ProcessingJobRow = Tables<'processing_jobs'>;
export type ConverterStatusRow = Tables<'converter_status'>;
