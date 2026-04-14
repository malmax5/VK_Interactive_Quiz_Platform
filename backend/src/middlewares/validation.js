import { z } from 'zod';

const ALLOWED_QUIZ_BASE_CATEGORIES = [
  'Общее',
  'Спорт',
  'Наука',
  'История',
  'География',
  'Искусство',
  'Кино и сериалы',
  'Музыка',
  'Литература',
  'Технологии',
  'Игры',
  'Другое'
];

const categorySchema = z.string().min(1, 'Category is required').max(120, 'Category is too long').refine(
  (value) => {
    const raw = String(value || '').trim();
    if (!raw) return false;

    const separatorIndex = raw.indexOf(':');
    const base = separatorIndex === -1 ? raw : raw.slice(0, separatorIndex).trim();
    if (!ALLOWED_QUIZ_BASE_CATEGORIES.includes(base)) {
      return false;
    }

    if (separatorIndex === -1) {
      return true;
    }

    const detail = raw.slice(separatorIndex + 1).trim();
    return detail.length > 0 && detail.length <= 20;
  },
  {
    message:
      'Category must be one of predefined categories or in format "Category: detail"'
  }
);

export const validateRequest = (schema) => {
  return (req, res, next) => {
    try {
      const validated = schema.parse(req.body);
      req.validatedBody = validated;
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        const details = error.issues || error.errors || [];
        return res.status(400).json({
          error: 'Validation error',
          details
        });
      }
      next(error);
    }
  };
};

// Validation schemas
export const registerSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  name: z.string().min(2, 'Name is required'),
  role: z.enum(['organizer', 'participant'], {
    errorMap: () => ({ message: 'Role must be organizer or participant' })
  })
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string()
});

export const quizSchema = z.object({
  title: z.string().min(3, 'Quiz title must be at least 3 characters'),
  description: z.string().optional(),
  category: categorySchema,
  timeLimitPerQuestion: z.number().positive('Time per question must be positive').optional(),
  isPublished: z.boolean().optional(),
  rules: z.record(z.string(), z.unknown()).optional()
});

export const questionSchema = z.object({
  questionText: z.string().min(3, 'Question text is required'),
  type: z.enum(['text', 'image']),
  selectionType: z.enum(['single', 'multiple']).optional(),
  scoringMode: z.enum(['all_or_nothing', 'per_option', 'custom_distribution']).optional(),
  maxSelections: z.preprocess(
    (value) => {
      if (value === null || value === undefined || value === '') return undefined;
      const numeric = Number(value);
      return Number.isFinite(numeric) ? numeric : value;
    },
    z.number().int().positive().optional()
  ),
  imageUrl: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().url('Image URL must be a valid URL').optional()
  ),
  points: z.number().positive('Points must be positive').optional(),
  orderNum: z.number().nonnegative().optional(),
  timeLimit: z.number().positive().optional()
}).superRefine((data, ctx) => {
  if (data.type === 'image' && !data.imageUrl) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['imageUrl'],
      message: 'Image URL is required when type is image'
    });
  }

  if (data.selectionType === 'single' && data.maxSelections && data.maxSelections !== 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['maxSelections'],
      message: 'For single choice questions maxSelections must be 1'
    });
  }

  if (data.selectionType !== 'multiple' && data.scoringMode && data.scoringMode !== 'all_or_nothing') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['scoringMode'],
      message: 'Advanced scoring modes are available only for multiple choice questions'
    });
  }
});

export const answerOptionSchema = z.object({
  optionText: z.string().min(1, 'Option text is required'),
  isCorrect: z.boolean().optional(),
  points: z.number().int().min(0, 'Option points must be non-negative').optional(),
  orderNum: z.number().nonnegative().optional()
});

export const submitAnswerSchema = z.object({
  selectedOptionIds: z.array(z.string().uuid()).min(1, 'At least one option must be selected')
});

export const createRoomSchema = z.object({
  quizId: z.string().uuid('quizId must be a valid UUID'),
  mode: z.enum(['live', 'individual']).optional(),
  expiresAt: z.string().datetime().optional()
});

export default validateRequest;
