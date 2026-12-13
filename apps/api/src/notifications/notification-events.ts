/** Raised when a customer submits a review. */
export const REVIEW_CREATED = 'review.created';
export interface ReviewCreatedEvent {
  reviewId: string;
  productId: string;
  productName: string;
  rating: number;
  authorName: string;
}

/** Raised when a customer asks a question about a product. */
export const QUESTION_CREATED = 'product-question.created';
export interface QuestionCreatedEvent {
  questionId: string;
  productId: string;
  productName: string;
  question: string;
  authorName: string;
}
