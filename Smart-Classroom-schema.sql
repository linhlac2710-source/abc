--
-- PostgreSQL database dump
--

\restrict I9dHLFAMtQiJg7aA7PgqDYBJINLUQ4zGdDwdHIKYhDEKddGMqC5Jyv5sWWdJlcz

-- Dumped from database version 16.14
-- Dumped by pg_dump version 16.14

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA public;


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS 'standard public schema';


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: alembic_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.alembic_version (
    version_num character varying(32) NOT NULL
);


--
-- Name: assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assignments (
    id integer NOT NULL,
    class_id integer NOT NULL,
    title character varying(150) NOT NULL,
    description character varying(1000),
    deadline timestamp without time zone NOT NULL,
    max_score double precision DEFAULT 10.0 NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: assignments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.assignments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: assignments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.assignments_id_seq OWNED BY public.assignments.id;


--
-- Name: attendance_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_records (
    id integer NOT NULL,
    session_id integer NOT NULL,
    student_id integer NOT NULL,
    check_in_time timestamp without time zone DEFAULT now() NOT NULL,
    latitude double precision,
    longitude double precision,
    distance_from_classroom double precision,
    status character varying(7) DEFAULT 'PRESENT'::character varying NOT NULL,
    anomaly_flag boolean NOT NULL,
    anomaly_score double precision NOT NULL
);


--
-- Name: attendance_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attendance_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attendance_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attendance_records_id_seq OWNED BY public.attendance_records.id;


--
-- Name: attendance_sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attendance_sessions (
    id integer NOT NULL,
    class_id integer NOT NULL,
    start_time timestamp without time zone NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    latitude double precision,
    longitude double precision,
    radius_meters double precision NOT NULL,
    qr_token character varying(100),
    is_active boolean NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: attendance_sessions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attendance_sessions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attendance_sessions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attendance_sessions_id_seq OWNED BY public.attendance_sessions.id;


--
-- Name: class_assignment_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.class_assignment_requests (
    id integer NOT NULL,
    class_id integer NOT NULL,
    lecturer_user_id integer NOT NULL,
    status character varying(8) NOT NULL,
    title character varying(200) NOT NULL,
    message text NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    responded_at timestamp without time zone
);


--
-- Name: class_assignment_requests_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.class_assignment_requests_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: class_assignment_requests_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.class_assignment_requests_id_seq OWNED BY public.class_assignment_requests.id;


--
-- Name: classes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.classes (
    id integer NOT NULL,
    class_code character varying(50) NOT NULL,
    name character varying(150) NOT NULL,
    description character varying(500),
    lecturer_id integer NOT NULL,
    capacity integer NOT NULL,
    semester character varying(50) NOT NULL,
    academic_year character varying(50) NOT NULL,
    status character varying(8) NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    start_date date NOT NULL,
    duration_weeks integer NOT NULL
);


--
-- Name: classes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.classes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: classes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.classes_id_seq OWNED BY public.classes.id;


--
-- Name: db_health_check; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.db_health_check (
    id integer NOT NULL,
    status character varying(50) NOT NULL,
    checked_at timestamp without time zone NOT NULL
);


--
-- Name: db_health_check_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.db_health_check_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: db_health_check_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.db_health_check_id_seq OWNED BY public.db_health_check.id;


--
-- Name: enrollments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.enrollments (
    id integer NOT NULL,
    class_id integer NOT NULL,
    student_id integer NOT NULL,
    status character varying(9) NOT NULL,
    enrolled_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: enrollments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.enrollments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: enrollments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.enrollments_id_seq OWNED BY public.enrollments.id;


--
-- Name: grades; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.grades (
    id integer NOT NULL,
    class_id integer NOT NULL,
    student_id integer NOT NULL,
    component_name character varying(50) NOT NULL,
    score double precision NOT NULL,
    max_score double precision NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: grades_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.grades_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: grades_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.grades_id_seq OWNED BY public.grades.id;


--
-- Name: learning_analytics; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.learning_analytics (
    id integer NOT NULL,
    student_id integer NOT NULL,
    class_id integer NOT NULL,
    attendance_rate double precision NOT NULL,
    assignment_completion_rate double precision NOT NULL,
    average_grade double precision NOT NULL,
    quiz_average double precision NOT NULL,
    late_submission_count integer NOT NULL,
    risk_level character varying(8) NOT NULL,
    calculated_at timestamp without time zone DEFAULT now() NOT NULL,
    missing_assignment_count integer DEFAULT 0 NOT NULL,
    absence_count integer DEFAULT 0 NOT NULL,
    risk_score double precision DEFAULT '0'::double precision NOT NULL,
    risk_reasons character varying(500)
);


--
-- Name: learning_analytics_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.learning_analytics_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: learning_analytics_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.learning_analytics_id_seq OWNED BY public.learning_analytics.id;


--
-- Name: learning_recommendations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.learning_recommendations (
    id integer NOT NULL,
    student_id integer NOT NULL,
    class_id integer NOT NULL,
    recommendation_type character varying(21) NOT NULL,
    title character varying(150) NOT NULL,
    description character varying(500) NOT NULL,
    priority character varying(6) NOT NULL,
    reason character varying(500) NOT NULL,
    target_topic character varying(100),
    recommended_order integer NOT NULL,
    status character varying(30) NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: learning_recommendations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.learning_recommendations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: learning_recommendations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.learning_recommendations_id_seq OWNED BY public.learning_recommendations.id;


--
-- Name: lecturers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lecturers (
    id integer NOT NULL,
    user_id integer NOT NULL,
    lecturer_code character varying(50) NOT NULL,
    department character varying(100) NOT NULL
);


--
-- Name: lecturers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.lecturers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: lecturers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.lecturers_id_seq OWNED BY public.lecturers.id;


--
-- Name: quiz_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quiz_results (
    id integer NOT NULL,
    class_id integer NOT NULL,
    student_id integer NOT NULL,
    topic character varying(100) NOT NULL,
    score double precision NOT NULL,
    max_score double precision NOT NULL,
    attempt_number integer NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    quiz_id integer
);


--
-- Name: quiz_results_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.quiz_results_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: quiz_results_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.quiz_results_id_seq OWNED BY public.quiz_results.id;


--
-- Name: quizzes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quizzes (
    id integer NOT NULL,
    class_id integer NOT NULL,
    title character varying(150) NOT NULL,
    description character varying(500),
    total_points double precision NOT NULL,
    available_from timestamp without time zone,
    due_at timestamp without time zone,
    is_active boolean NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: quizzes_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.quizzes_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: quizzes_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.quizzes_id_seq OWNED BY public.quizzes.id;


--
-- Name: schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schedules (
    id integer NOT NULL,
    class_id integer NOT NULL,
    day_of_week character varying(20) NOT NULL,
    start_time character varying(10) NOT NULL,
    end_time character varying(10) NOT NULL,
    room character varying(50) NOT NULL,
    semester character varying(50) NOT NULL
);


--
-- Name: schedules_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.schedules_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: schedules_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.schedules_id_seq OWNED BY public.schedules.id;


--
-- Name: smart_classroom_state; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.smart_classroom_state (
    id smallint NOT NULL,
    state jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT smart_classroom_state_id_check CHECK ((id = 1))
);


--
-- Name: students; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.students (
    id integer NOT NULL,
    user_id integer NOT NULL,
    student_code character varying(50) NOT NULL,
    major character varying(100) NOT NULL,
    year integer NOT NULL
);


--
-- Name: students_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.students_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: students_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.students_id_seq OWNED BY public.students.id;


--
-- Name: submissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.submissions (
    id integer NOT NULL,
    assignment_id integer NOT NULL,
    student_id integer NOT NULL,
    submitted_at timestamp without time zone DEFAULT now() NOT NULL,
    content_url character varying(500),
    status character varying(9) NOT NULL,
    score double precision
);


--
-- Name: submissions_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.submissions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: submissions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.submissions_id_seq OWNED BY public.submissions.id;


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    username character varying(50) NOT NULL,
    email character varying(255) NOT NULL,
    password_hash character varying(255) NOT NULL,
    full_name character varying(100) NOT NULL,
    role character varying(8) NOT NULL,
    is_active boolean NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: assignments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assignments ALTER COLUMN id SET DEFAULT nextval('public.assignments_id_seq'::regclass);


--
-- Name: attendance_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records ALTER COLUMN id SET DEFAULT nextval('public.attendance_records_id_seq'::regclass);


--
-- Name: attendance_sessions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_sessions ALTER COLUMN id SET DEFAULT nextval('public.attendance_sessions_id_seq'::regclass);


--
-- Name: class_assignment_requests id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_assignment_requests ALTER COLUMN id SET DEFAULT nextval('public.class_assignment_requests_id_seq'::regclass);


--
-- Name: classes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.classes ALTER COLUMN id SET DEFAULT nextval('public.classes_id_seq'::regclass);


--
-- Name: db_health_check id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.db_health_check ALTER COLUMN id SET DEFAULT nextval('public.db_health_check_id_seq'::regclass);


--
-- Name: enrollments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments ALTER COLUMN id SET DEFAULT nextval('public.enrollments_id_seq'::regclass);


--
-- Name: grades id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades ALTER COLUMN id SET DEFAULT nextval('public.grades_id_seq'::regclass);


--
-- Name: learning_analytics id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_analytics ALTER COLUMN id SET DEFAULT nextval('public.learning_analytics_id_seq'::regclass);


--
-- Name: learning_recommendations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_recommendations ALTER COLUMN id SET DEFAULT nextval('public.learning_recommendations_id_seq'::regclass);


--
-- Name: lecturers id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturers ALTER COLUMN id SET DEFAULT nextval('public.lecturers_id_seq'::regclass);


--
-- Name: quiz_results id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_results ALTER COLUMN id SET DEFAULT nextval('public.quiz_results_id_seq'::regclass);


--
-- Name: quizzes id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quizzes ALTER COLUMN id SET DEFAULT nextval('public.quizzes_id_seq'::regclass);


--
-- Name: schedules id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedules ALTER COLUMN id SET DEFAULT nextval('public.schedules_id_seq'::regclass);


--
-- Name: students id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students ALTER COLUMN id SET DEFAULT nextval('public.students_id_seq'::regclass);


--
-- Name: submissions id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions ALTER COLUMN id SET DEFAULT nextval('public.submissions_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: alembic_version alembic_version_pkc; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.alembic_version
    ADD CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num);


--
-- Name: assignments assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assignments
    ADD CONSTRAINT assignments_pkey PRIMARY KEY (id);


--
-- Name: attendance_records attendance_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_pkey PRIMARY KEY (id);


--
-- Name: attendance_sessions attendance_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_sessions
    ADD CONSTRAINT attendance_sessions_pkey PRIMARY KEY (id);


--
-- Name: class_assignment_requests class_assignment_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_assignment_requests
    ADD CONSTRAINT class_assignment_requests_pkey PRIMARY KEY (id);


--
-- Name: classes classes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.classes
    ADD CONSTRAINT classes_pkey PRIMARY KEY (id);


--
-- Name: db_health_check db_health_check_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.db_health_check
    ADD CONSTRAINT db_health_check_pkey PRIMARY KEY (id);


--
-- Name: enrollments enrollments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_pkey PRIMARY KEY (id);


--
-- Name: grades grades_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades
    ADD CONSTRAINT grades_pkey PRIMARY KEY (id);


--
-- Name: learning_analytics learning_analytics_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_analytics
    ADD CONSTRAINT learning_analytics_pkey PRIMARY KEY (id);


--
-- Name: learning_recommendations learning_recommendations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_recommendations
    ADD CONSTRAINT learning_recommendations_pkey PRIMARY KEY (id);


--
-- Name: lecturers lecturers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturers
    ADD CONSTRAINT lecturers_pkey PRIMARY KEY (id);


--
-- Name: quiz_results quiz_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_results
    ADD CONSTRAINT quiz_results_pkey PRIMARY KEY (id);


--
-- Name: quizzes quizzes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quizzes
    ADD CONSTRAINT quizzes_pkey PRIMARY KEY (id);


--
-- Name: schedules schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedules
    ADD CONSTRAINT schedules_pkey PRIMARY KEY (id);


--
-- Name: smart_classroom_state smart_classroom_state_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.smart_classroom_state
    ADD CONSTRAINT smart_classroom_state_pkey PRIMARY KEY (id);


--
-- Name: students students_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_pkey PRIMARY KEY (id);


--
-- Name: submissions submissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_pkey PRIMARY KEY (id);


--
-- Name: attendance_records uq_attendance_session_student; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT uq_attendance_session_student UNIQUE (session_id, student_id);


--
-- Name: enrollments uq_enrollment_class_student; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT uq_enrollment_class_student UNIQUE (class_id, student_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: ix_assignments_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_assignments_class_id ON public.assignments USING btree (class_id);


--
-- Name: ix_attendance_records_session_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_attendance_records_session_id ON public.attendance_records USING btree (session_id);


--
-- Name: ix_attendance_records_student_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_attendance_records_student_id ON public.attendance_records USING btree (student_id);


--
-- Name: ix_attendance_session_student; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_attendance_session_student ON public.attendance_records USING btree (session_id, student_id);


--
-- Name: ix_attendance_sessions_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_attendance_sessions_class_id ON public.attendance_sessions USING btree (class_id);


--
-- Name: ix_attendance_sessions_qr_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_attendance_sessions_qr_token ON public.attendance_sessions USING btree (qr_token);


--
-- Name: ix_class_assignment_requests_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_class_assignment_requests_class_id ON public.class_assignment_requests USING btree (class_id);


--
-- Name: ix_class_assignment_requests_lecturer_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_class_assignment_requests_lecturer_user_id ON public.class_assignment_requests USING btree (lecturer_user_id);


--
-- Name: ix_class_assignment_requests_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_class_assignment_requests_status ON public.class_assignment_requests USING btree (status);


--
-- Name: ix_classes_class_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_classes_class_code ON public.classes USING btree (class_code);


--
-- Name: ix_classes_lecturer_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_classes_lecturer_id ON public.classes USING btree (lecturer_id);


--
-- Name: ix_enrollment_class_student; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enrollment_class_student ON public.enrollments USING btree (class_id, student_id);


--
-- Name: ix_enrollments_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enrollments_class_id ON public.enrollments USING btree (class_id);


--
-- Name: ix_enrollments_student_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_enrollments_student_id ON public.enrollments USING btree (student_id);


--
-- Name: ix_grades_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_grades_class_id ON public.grades USING btree (class_id);


--
-- Name: ix_grades_student_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_grades_student_id ON public.grades USING btree (student_id);


--
-- Name: ix_learning_analytics_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_learning_analytics_class_id ON public.learning_analytics USING btree (class_id);


--
-- Name: ix_learning_analytics_student_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_learning_analytics_student_id ON public.learning_analytics USING btree (student_id);


--
-- Name: ix_learning_recommendations_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_learning_recommendations_class_id ON public.learning_recommendations USING btree (class_id);


--
-- Name: ix_learning_recommendations_student_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_learning_recommendations_student_id ON public.learning_recommendations USING btree (student_id);


--
-- Name: ix_lecturers_lecturer_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_lecturers_lecturer_code ON public.lecturers USING btree (lecturer_code);


--
-- Name: ix_lecturers_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_lecturers_user_id ON public.lecturers USING btree (user_id);


--
-- Name: ix_quiz_results_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quiz_results_class_id ON public.quiz_results USING btree (class_id);


--
-- Name: ix_quiz_results_quiz_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quiz_results_quiz_id ON public.quiz_results USING btree (quiz_id);


--
-- Name: ix_quiz_results_student_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quiz_results_student_id ON public.quiz_results USING btree (student_id);


--
-- Name: ix_quizzes_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_quizzes_class_id ON public.quizzes USING btree (class_id);


--
-- Name: ix_schedules_class_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_schedules_class_id ON public.schedules USING btree (class_id);


--
-- Name: ix_schedules_room; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_schedules_room ON public.schedules USING btree (room);


--
-- Name: ix_students_student_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_students_student_code ON public.students USING btree (student_code);


--
-- Name: ix_students_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_students_user_id ON public.students USING btree (user_id);


--
-- Name: ix_submissions_assignment_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_submissions_assignment_id ON public.submissions USING btree (assignment_id);


--
-- Name: ix_submissions_student_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_submissions_student_id ON public.submissions USING btree (student_id);


--
-- Name: ix_users_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_users_email ON public.users USING btree (email);


--
-- Name: ix_users_role; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_users_role ON public.users USING btree (role);


--
-- Name: ix_users_username; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ix_users_username ON public.users USING btree (username);


--
-- Name: assignments assignments_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assignments
    ADD CONSTRAINT assignments_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: attendance_records attendance_records_session_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_session_id_fkey FOREIGN KEY (session_id) REFERENCES public.attendance_sessions(id) ON DELETE CASCADE;


--
-- Name: attendance_records attendance_records_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_records
    ADD CONSTRAINT attendance_records_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: attendance_sessions attendance_sessions_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attendance_sessions
    ADD CONSTRAINT attendance_sessions_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: class_assignment_requests class_assignment_requests_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_assignment_requests
    ADD CONSTRAINT class_assignment_requests_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: class_assignment_requests class_assignment_requests_lecturer_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.class_assignment_requests
    ADD CONSTRAINT class_assignment_requests_lecturer_user_id_fkey FOREIGN KEY (lecturer_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: classes classes_lecturer_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.classes
    ADD CONSTRAINT classes_lecturer_id_fkey FOREIGN KEY (lecturer_id) REFERENCES public.lecturers(id) ON DELETE RESTRICT;


--
-- Name: enrollments enrollments_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: enrollments enrollments_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.enrollments
    ADD CONSTRAINT enrollments_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: quiz_results fk_quiz_results_quiz_id; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_results
    ADD CONSTRAINT fk_quiz_results_quiz_id FOREIGN KEY (quiz_id) REFERENCES public.quizzes(id) ON DELETE CASCADE;


--
-- Name: grades grades_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades
    ADD CONSTRAINT grades_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: grades grades_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.grades
    ADD CONSTRAINT grades_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: learning_analytics learning_analytics_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_analytics
    ADD CONSTRAINT learning_analytics_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: learning_analytics learning_analytics_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_analytics
    ADD CONSTRAINT learning_analytics_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: learning_recommendations learning_recommendations_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_recommendations
    ADD CONSTRAINT learning_recommendations_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: learning_recommendations learning_recommendations_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.learning_recommendations
    ADD CONSTRAINT learning_recommendations_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: lecturers lecturers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lecturers
    ADD CONSTRAINT lecturers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: quiz_results quiz_results_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_results
    ADD CONSTRAINT quiz_results_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: quiz_results quiz_results_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quiz_results
    ADD CONSTRAINT quiz_results_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- Name: quizzes quizzes_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quizzes
    ADD CONSTRAINT quizzes_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: schedules schedules_class_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schedules
    ADD CONSTRAINT schedules_class_id_fkey FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE;


--
-- Name: students students_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.students
    ADD CONSTRAINT students_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: submissions submissions_assignment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES public.assignments(id) ON DELETE CASCADE;


--
-- Name: submissions submissions_student_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.submissions
    ADD CONSTRAINT submissions_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict I9dHLFAMtQiJg7aA7PgqDYBJINLUQ4zGdDwdHIKYhDEKddGMqC5Jyv5sWWdJlcz

