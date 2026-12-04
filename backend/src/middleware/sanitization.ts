import { Request, Response, NextFunction } from 'express';
import { logger } from '@/services/logger';

/**
 * Input sanitization middleware
 * Prevents stored XSS by stripping HTML tags from user input.
 *
 * Plain text is NOT entity-encoded ("&" stays "&", "a < b" stays as is):
 * the API returns JSON and the frontend escapes on render, so encoding
 * here would only corrupt data. Password-like fields are never touched.
 */

interface SanitizationOptions {
  allowedTags?: string[];
}

/**
 * Default sanitization configuration - strips all HTML tags
 */
const DEFAULT_CONFIG: SanitizationOptions = {
  allowedTags: [],
};

/**
 * Configuration for message content
 * Allows basic formatting tags (without any attributes)
 */
const MESSAGE_CONFIG: SanitizationOptions = {
  allowedTags: ['b', 'i', 'em', 'strong', 'br', 'p'],
};

// Fields that must never be modified (passwords, secrets, tokens)
const SKIP_FIELD_PATTERN = /password|secret|token/i;

// Elements whose whole content must be dropped, not only the tags
const DANGEROUS_BLOCK_PATTERN = /<(script|style|iframe|object|embed|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
// HTML comments
const COMMENT_PATTERN = /<!--[\s\S]*?-->/g;
// Any tag: "<" directly followed by a letter, "/" or "!" (so "a < b" is left alone)
const TAG_PATTERN = /<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*>|<![^>]*>/g;

/**
 * Recursively sanitize an object
 */
function sanitizeObject(obj: any, config: SanitizationOptions = DEFAULT_CONFIG): any {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj === 'string') {
    return sanitizeString(obj, config);
  }

  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeObject(item, config));
  }

  if (typeof obj === 'object') {
    const sanitized: any = {};
    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        sanitized[key] = SKIP_FIELD_PATTERN.test(key)
          ? obj[key]
          : sanitizeObject(obj[key], config);
      }
    }
    return sanitized;
  }

  // Return primitives as-is (numbers, booleans, etc.)
  return obj;
}

/**
 * Strip HTML tags from a string value (no entity encoding)
 */
function sanitizeString(value: string, config: SanitizationOptions = DEFAULT_CONFIG): string {
  if (!value || typeof value !== 'string') {
    return value;
  }

  const allowed = new Set((config.allowedTags || []).map(t => t.toLowerCase()));

  const sanitized = value
    .replace(DANGEROUS_BLOCK_PATTERN, '')
    .replace(COMMENT_PATTERN, '')
    .replace(TAG_PATTERN, (match: string, tagName?: string) => {
      if (tagName && allowed.has(tagName.toLowerCase())) {
        // Keep allowed formatting tags, but drop all attributes
        const closing = match.startsWith('</');
        return closing ? `</${tagName.toLowerCase()}>` : `<${tagName.toLowerCase()}>`;
      }
      return '';
    });

  // Log if content was modified (potential XSS attempt)
  if (sanitized !== value) {
    logger.warn('Input sanitization modified content', {
      original: value.substring(0, 100),
      sanitized: sanitized.substring(0, 100),
      removed: value.length - sanitized.length
    });
  }

  return sanitized;
}

/**
 * General input sanitization middleware
 * Sanitizes all string fields in request body
 * Strips all HTML tags by default
 */
export const sanitizeInput = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    if (req.body && typeof req.body === 'object') {
      req.body = sanitizeObject(req.body, DEFAULT_CONFIG);
    }

    if (req.query && typeof req.query === 'object') {
      req.query = sanitizeObject(req.query, DEFAULT_CONFIG);
    }

    next();
  } catch (error) {
    logger.error('Error during input sanitization', { error });
    next(error);
  }
};

/**
 * Sanitization middleware for message content
 * Allows basic formatting tags but removes dangerous content
 */
export const sanitizeMessageInput = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    if (req.body) {
      // Sanitize content/notes with message-specific config
      if (typeof req.body.content === 'string') {
        req.body.content = sanitizeString(req.body.content, MESSAGE_CONFIG);
      }

      if (typeof req.body.notes === 'string') {
        req.body.notes = sanitizeString(req.body.notes, MESSAGE_CONFIG);
      }

      // Strip all HTML from other fields
      const fieldsToStrip = ['subject', 'title', 'name', 'description'];
      fieldsToStrip.forEach(field => {
        if (typeof req.body[field] === 'string') {
          req.body[field] = sanitizeString(req.body[field], DEFAULT_CONFIG);
        }
      });
    }

    next();
  } catch (error) {
    logger.error('Error during message sanitization', { error });
    next(error);
  }
};

/**
 * Sanitization middleware for shift/employee data
 * Very strict - no HTML allowed
 */
export const sanitizeShiftInput = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    if (req.body && typeof req.body === 'object') {
      // Strip all HTML tags from all string fields
      req.body = sanitizeObject(req.body, DEFAULT_CONFIG);
    }

    next();
  } catch (error) {
    logger.error('Error during shift data sanitization', { error });
    next(error);
  }
};

export default {
  sanitizeInput,
  sanitizeMessageInput,
  sanitizeShiftInput,
};

