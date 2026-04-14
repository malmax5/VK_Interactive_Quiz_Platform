import AuthService from '../services/authService.js';

export class AuthController {
  static async register(req, res, next) {
    try {
      const { email, password, name, role } = req.validatedBody;
      const result = await AuthService.registerUser(email, password, name, role);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async login(req, res, next) {
    try {
      const { email, password } = req.validatedBody;
      const result = await AuthService.loginUser(email, password);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async getProfile(req, res, next) {
    try {
      const user = await AuthService.getUserProfile(req.userId);
      res.status(200).json(user);
    } catch (error) {
      next(error);
    }
  }
}

export default AuthController;
