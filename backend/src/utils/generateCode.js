/**
 * Generate a unique room code for quizzes
 * Format: 6 uppercase alphanumeric characters (e.g., "ABC123")
 * @returns {string} Unique room code
 */
export const generateRoomCode = () => {
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return code;
};

/**
 * Check if a room code is valid format
 * @param {string} code - Room code to validate
 * @returns {boolean} True if valid format
 */
export const isValidRoomCode = (code) => {
  return /^[A-Z0-9]{6}$/.test(code);
};

export default generateRoomCode;
